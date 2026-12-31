import { normalizeDestination, normalizeOwnerPhoneNumber } from "./phone-identity.js";
import { createHash } from "node:crypto";
import { escapeLiteral, type PoolClient } from "pg";
import { retainedRuntimeCheckpointSql } from "./domains/runtime-handoff/checkpoint-retention.js";
import { runtimeOperationDedupCutoffSql } from "./domains/runtime-handoff/operation-dedup-retention.js";
import type { Cp2Snapshot } from "./store.js";
import { systemShop } from "./domains/system-shop/catalogue.js";
import {
  createChannelGatewayFromEnvironment,
  type CanonicalInboundChannelMessage
} from "../messaging/channel-gateway.js";

const globalCollections = new Set<keyof Cp2Snapshot>([
  "modelCatalog",
  "agentCatalog",
  "platformOperators"
]);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const conversationChildren = new Set<keyof Cp2Snapshot>([
  "conversationParticipants",
  "conversationMessages",
  "conversationAttachments",
  "conversationChannels",
  "messageDeliveryAttempts",
  "messageNotificationDeliveries"
]);
// Runtime task rows carry a taskId rather than tenant columns, so they load with the
// conversations the caller works in. runtimeHandoffs is deliberately NOT here: its predicate is
// narrower (checkpoint-retention.ts) and defined by its own branch below, which this generic
// branch would otherwise shadow (dead retention code, every checkpoint of every conversation
// loaded).
const runtimeTaskCollections = new Set<keyof Cp2Snapshot>([
  "runtimeTaskHeads",
  "runtimeTaskInstances",
  "runtimeTransfers",
  "runtimeExecutionEvents"
]);

/**
 * Runtime checkpoint rows carry no tenant columns: they belong to a task, and a task id is a
 * conversation id. They load with the conversations the caller works in
 * (edge_task_conversation_ids); checkpoints load only while they are kept (see the predicate).
 * Without this every
 * later agent turn in a conversation saw no checkpoint, bootstrapped version 1 again, and failed
 * on cp2_runtime_handoffs_task_version_idx (23505), answering 503 to the second message.
 */
const taskColumn = new Map<keyof Cp2Snapshot, string>([
  ["runtimeHandoffs", "task_id"],
  ["runtimeTransfers", "task_id"],
  ["runtimeExecutionEvents", "task_id"],
  ["runtimeTaskHeads", "entity_id"],
  ["runtimeTaskInstances", "entity_id"]
]);

/** The arguments of a JSON-RPC tools/call body, or nothing. */
function mcpArguments(input: Record<string, unknown>): Record<string, unknown> {
  const params = input.params as { arguments?: unknown } | null | undefined;
  const values = params?.arguments;
  return values !== null && typeof values === "object" ? (values as Record<string, unknown>) : {};
}

/** CTEs shadow only loader reads. Persistence always targets the real tables by explicit IDs. */
export async function createEdgeSnapshotScope(
  client: PoolClient,
  request: Request,
  path: string,
  payload?: Buffer,
  trustedActor?: { daemonOwnerUserId: string }
) {
  const sessionId =
    (request.headers.get("cookie") ?? "").match(
      /(?:^|;\s*)grogoni_session=([a-f0-9-]{36})(?:;|$)/i
    )?.[1] ?? null;
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  // Recovery identifies its target independently of any guest or other account cookie/token.
  const recoveryTarget =
    /^\/auth\/recovery\/(?:start|verify|reset-password|reset-pin|device-approval\/status)$/.test(
      path
    );
  let input: Record<string, unknown> = {};
  if (payload && request.headers.get("content-type")?.includes("application/json")) {
    try {
      input = JSON.parse(payload.toString());
    } catch {
      /* Original route returns validation errors. */
    }
  } else if (
    payload &&
    request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")
  ) {
    input = Object.fromEntries(new URLSearchParams(payload.toString()));
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) input = {};
  // A provider callback has no browser session. Resolve only authenticated sender
  // accounts, linked threads, or one-time customer grants into its tenant scope.
  const webhookProvider =
    request.method === "POST"
      ? path.match(
          /^\/v1\/webhooks\/channels\/(telegram|whatsapp|messenger|instagram|tiktok|x|sms)$/
        )?.[1]
      : undefined;
  let inbound: CanonicalInboundChannelMessage[] = [];
  if (webhookProvider && payload) {
    try {
      inbound = createChannelGatewayFromEnvironment().normalizeInboundBatch({
        provider: webhookProvider as CanonicalInboundChannelMessage["provider"],
        headers: Object.fromEntries(request.headers),
        payload: input,
        rawBody: payload
      });
    } catch {
      /* The route returns the provider's authentication/validation error. */
    }
  }
  const webhookBusinesses = inbound.flatMap((message) =>
    message.businessId ? [message.businessId] : []
  );
  const webhookThreads = inbound.map((message) => message.externalConversationId);
  const webhookGrants = inbound.flatMap((message) =>
    message.linkToken ? [createHash("sha256").update(message.linkToken).digest("hex")] : []
  );
  const sqlList = (values: string[]) =>
    values.length ? values.map(escapeLiteral).join(",") : "null";
  let webhookScope = inbound.length
    ? `
      union select business_id from public.conversation_channels where record->>'provider' = ${escapeLiteral(webhookProvider!)} and record->>'externalConversationId' in (${sqlList(webhookThreads)})
      union select business_id from public.channel_identity_link_grants where record->>'provider' = ${escapeLiteral(webhookProvider!)} and record->>'tokenHash' in (${sqlList(webhookGrants)}) and (record->>'expiresAt')::timestamptz > now()
      union select id::text from public.businesses where id::text in (${sqlList(webhookBusinesses)})`
    : "";
  // Android SMS Gateway webhooks carry no session either: the path token (stored hashed) names
  // the connection, whose shop is loaded so delivery states reach its messages. The route itself
  // still verifies the signature; an unknown token loads nothing. Only while the companion is on,
  // so a deployment without its tables never queries them.
  const smsWebhookToken =
    request.method === "POST" && process.env.SMS_GATEWAY_ENABLED?.trim().match(/^(1|true|yes|on)$/i)
      ? path.match(/^\/v1\/sms-gateway\/webhooks\/([A-Za-z0-9_-]{20,128})$/)?.[1]
      : undefined;
  // The shops of the connection the token names (business_id, or the owner's shops).
  let smsWebhookBusinesses: string | null = null;
  if (smsWebhookToken !== undefined) {
    const tokenHash = escapeLiteral(createHash("sha256").update(smsWebhookToken).digest("hex"));
    smsWebhookBusinesses = `select business_id from public.sms_gateway_connections where webhook_token_hash = ${tokenHash} and revoked_at is null and business_id is not null
      union select membership.business_id::text from public.sms_gateway_connections sms_conn
        join public.users sms_owner on sms_owner.account_id::text = sms_conn.account_id
        join public.business_memberships membership on membership.user_id = sms_owner.id
        where sms_conn.webhook_token_hash = ${tokenHash} and sms_conn.revoked_at is null and sms_conn.business_id is null`;
    webhookScope += `
      union ${smsWebhookBusinesses}`;
  }
  const publicAgent = path.match(/^\/public\/storefronts\/([^/]+)/)?.[1];
  let recipient = typeof input.recipient === "string" ? input.recipient.trim() : "";
  if (recipient && !recipient.startsWith("network-node:")) {
    try {
      recipient = normalizeDestination(recipient.includes("@") ? "email" : "phone", recipient);
    } catch {
      /* The route returns the authoritative recipient validation error. */
    }
  }
  const credential =
    input.response && typeof input.response === "object" && "id" in input.response
      ? String(input.response.id)
      : "";
  const ceremony = typeof input.ceremonyId === "string" ? input.ceremonyId : "";
  const codeHash = createHash("sha256")
    .update(typeof input.code === "string" ? input.code : "")
    .digest("hex");
  const callbackState =
    typeof input.state === "string" ? input.state : new URL(request.url).searchParams.get("state");
  const oauthStateHash = escapeLiteral(
    /^\/(?:api\/)?auth\/oauth\/(?:callback|[^/]+\/callback)$/.test(path) && callbackState
      ? createHash("sha256").update(callbackState).digest("hex")
      : ""
  );
  const dedupTask = requestedRuntimeTask(path, input);
  const businessId =
    path.match(/^\/businesses\/([^/]+)/)?.[1] ??
    (typeof input.businessId === "string"
      ? input.businessId
      : typeof input.activeShopId === "string"
        ? input.activeShopId
        : null);
  const trusted = trustedActor
    ? (
        await client.query(
          "select a.id as account_id,u.id as user_id,a.primary_auth_destination from users u join accounts a on a.id=u.account_id where u.id::text=$1 and a.status='active' and a.deleted_at is null",
          [trustedActor.daemonOwnerUserId]
        )
      ).rows[0]
    : undefined;
  const actor = trustedActor
    ? trusted
    : (
        await client.query(
          `with candidates as (
       select account_id, user_id from sessions where id = $1::uuid and revoked_at is null
         and expires_at > now() and absolute_expires_at > now() and inactivity_expires_at > now()
       union all select account_id, user_id from mcp_access_tokens where token_hash = $2
         and revoked_at is null and expires_at > now()
       union all select p.account_id::uuid, u.id from cp2_passkeys p join users u on u.account_id = p.account_id::uuid where p.entity_id = $3
       union all select d.account_id::uuid, u.id from cp2_device_recovery_credentials d
         join users u on u.account_id = d.account_id::uuid
         where d.entity_id = $7 and d.record->>'revokedAt' is null
       union all select s.account_id, s.user_id from cp2_edge_protocol_state p
         cross join lateral jsonb_array_elements(coalesce(p.record->'authorizationCodes', '[]'::jsonb)) code_grant
         join sessions s on s.id = (code_grant->1->>'sessionId')::uuid
         where p.entity_id = 'mcp' and code_grant->>0 = $4
       union all select t.account_id::uuid, u.id from cp2_auth_transactions t join users u on u.account_id = t.account_id::uuid
         where t.entity_id = $5::text and t.record->>'purpose' in ('login_mfa', 'recovery')
           and t.record->>'consumedAt' is null and (t.record->>'expiresAt')::timestamptz > now() and (t.record->>'attempts')::int < 5
       union all select i.account_id::uuid, u.id from cp2_account_identities i
         join users u on u.account_id = i.account_id::uuid
         where i.record->>'type' = 'email' and i.record->>'normalizedValue' = $6
           and i.record->>'verifiedAt' is not null
     ) select a.id as account_id, u.id as user_id, a.primary_auth_destination
       from candidates c join accounts a on a.id = c.account_id
       join users u on u.id = c.user_id and u.account_id = a.id
       where a.status = 'active' and a.deleted_at is null limit 1`,
          [
            // A recovery-approval poll comes from a signed-out browser that may still hold a guest
            // session. Its account is the one the approval names, found by transaction id below;
            // the guest cookie would otherwise win this `limit 1` and the approval could not load.
            sessionId && uuid.test(sessionId) && !recoveryTarget ? sessionId : null,
            createHash("sha256")
              .update(recoveryTarget ? "" : bearer)
              .digest("hex"),
            credential,
            path === "/oauth/token" ? codeHash : "",
            /^\/auth\/(?:mfa\/(?:email\/challenge|verify)|recovery\/(?:verify|reset-password|reset-pin|device-approval\/status))$/.test(
              path
            ) &&
            typeof input.transactionId === "string" &&
            uuid.test(input.transactionId)
              ? input.transactionId
              : null,
            path === "/auth/recovery/start" &&
            input.type === "email" &&
            typeof input.identifier === "string"
              ? input.identifier.trim().toLowerCase()
              : "",
            path.startsWith("/auth/device/recover") && typeof input.credentialId === "string"
              ? input.credentialId.trim().toLowerCase()
              : ""
          ]
        )
      ).rows[0];
  const actorAccount = escapeLiteral(actor?.account_id ?? "");
  const actorUser = escapeLiteral(actor?.user_id ?? "");
  const destination = escapeLiteral(actor?.primary_auth_destination ?? "");
  // Who already holds a phone as their sign-in. Scoped data cannot otherwise see them, so a guest
  // could take that number or become a phone account on it, and hit the unique index.
  const claimedPhone = escapeLiteral(canonicalClaimedPhone(path, input));
  const requestedBusiness = escapeLiteral(businessId && uuid.test(businessId) ? businessId : "");
  const systemShopInScope = systemShopScopedRoute(request.method, path);
  const storefront = escapeLiteral(publicAgent ? decodeURIComponent(publicAgent) : recipient);
  const buyOrderId = /^\/buy\/orders\/([^/]+)(?:\/pay(?:\/[a-z-]+)?)?$/u.exec(path)?.[1] ?? null;
  const payLinkToken =
    /^\/public\/pay\/([A-Za-z0-9_-]{16,64})(?:\/mpesa)?$/u.exec(path)?.[1] ?? null;
  // A shop page link (docs/commerce/shop-pages.md) names its shop by the hash of its token.
  const shopPageToken =
    /^\/public\/pages\/([A-Za-z0-9_-]{16,64})(?:\/open)?$/u.exec(path)?.[1] ?? null;
  const mpesaPaymentId = /^\/buy\/payments\/mpesa\/([^/]+)$/u.exec(path)?.[1] ?? null;
  const mpesaCallbackToken =
    /^\/public\/payments\/mpesa\/callback\/([A-Za-z0-9_-]{16,64})$/u.exec(path)?.[1] ?? null;
  const search = escapeLiteral(
    new URL(request.url).searchParams.get("query")?.trim().slice(0, 120) ?? ""
  );
  // An outside agent's grogoni.prepare_checkout names its items inside the JSON-RPC call.
  const requestedItems: unknown = path === "/mcp" ? mcpArguments(input).items : input.items;
  const checkoutShops = Array.isArray(requestedItems)
    ? requestedItems.flatMap((item) =>
        item && typeof item === "object" && typeof item.agentId === "string"
          ? [escapeLiteral(item.agentId)]
          : []
      )
    : [];
  const approvalTokenHash =
    /^\/businesses\/[^/]+\/runtime\/turns$/u.test(path) &&
    typeof input.confirmationToken === "string"
      ? createHash("sha256").update(input.confirmationToken).digest("hex")
      : "";
  const commerceDiscovery =
    path === "/public/commerce-offers" ||
    path === "/buy/search" ||
    path === "/buy/assistant" ||
    path.includes("/commerce-sources/distribution");
  const values =
    input.values && typeof input.values === "object"
      ? (input.values as Record<string, unknown>)
      : {};
  const targetBusinesses = [values.targetBusinessId, values.principalBusinessId].filter(
    (value): value is string => typeof value === "string" && uuid.test(value)
  );
  const offerIds = Array.isArray(input.items)
    ? input.items.flatMap((item) =>
        item &&
        typeof item === "object" &&
        item.sourceKind === "offer" &&
        typeof item.sourceId === "string"
          ? [item.sourceId]
          : []
      )
    : [];
  // The commerce graph (recursive over cp2_unified_commerce_records) is heavy: evaluating it costs
  // far more than the rest of the scope, and the scope's WITH clause is prepended to every
  // snapshot statement of a request. Only the routes that actually read commerce (offers,
  // discovery, checkout, and anything carrying offer/target business ids) get the real CTE; every
  // other request gets an empty relation, which the (unreferenced) downstream CTEs never scan.
  const needsCommerce =
    commerceDiscovery ||
    offerIds.length > 0 ||
    targetBusinesses.length > 0 ||
    checkoutShops.length > 0 ||
    path === "/public/commerce-offers" ||
    path.startsWith("/public/commerce-offers/") ||
    // Every /buy/* route (search, assistant, checkout) reads the commerce graph; so do the
    // received-broadcast and shop-order routes, which can carry offer references.
    path === "/buy" ||
    path.startsWith("/buy/") ||
    path === "/status-broadcasts/received" ||
    path === "/v1/shop-system/orders";
  const commerceMetadata = needsCommerce
    ? `with recursive own_businesses as (
    select business_id::text id from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid
    union select ${requestedBusiness} where ${requestedBusiness} <> ''
    union select id::text from public.businesses where grogoni_id = ${storefront} or id::text = ${storefront}
  ), seed as (
    select entity_id, record, business_id from public.cp2_unified_commerce_records where business_id in (select id from own_businesses)
      or record->>'targetBusinessId' in (select id from own_businesses)
      or record->>'principalBusinessId' in (select id from own_businesses)
      or entity_id in (${sqlList(offerIds)})
    union select entity_id, record, business_id from (select * from public.cp2_unified_commerce_records where ${commerceDiscovery ? "true" : "false"} and (record->>'kind'='offer' and record->>'status'='published' or record->>'kind'='representation' and record->>'status'='authorized') order by entity_id limit 500) public_commerce
  ), linked as (
    select entity_id, record, business_id, array[entity_id] path from seed
    union all select parent.entity_id, parent.record, parent.business_id, linked.path || parent.entity_id
      from linked join public.cp2_unified_commerce_records parent on parent.entity_id in (linked.record->>'upstreamOfferId', linked.record->>'sourceId', linked.record->>'representationId')
      where not parent.entity_id = any(linked.path) and cardinality(linked.path) < 24
  ) select distinct entity_id, record, business_id from linked`
    : `select null::text as entity_id, null::jsonb as record, null::text as business_id where false`;
  // A customer's shop-update choices name shops they do not work in: only those shops' business
  // rows load (for the existence check and the names), never the rest of their data.
  const preferenceShop = /^\/v1\/broadcast-preferences\/([^/]+)$/u.exec(path)?.[1] ?? "";
  const ctes: [string, string][] = [
    ["edge_commerce_records", commerceMetadata],
    [
      "edge_preference_business_ids",
      path === "/v1/broadcast-preferences"
        ? `select business_id as id from public.cp2_broadcast_preferences where account_id = ${actorAccount} and ${actorAccount} <> ''`
        : uuid.test(preferenceShop)
          ? `select ${escapeLiteral(preferenceShop)}::text as id`
          : `select null::text as id where false`
    ],
    [
      "edge_recipient_node_ids",
      `select entity_id as id from public.cp2_network_nodes where record->>'grogoniUserId' = nullif(${actorUser}, '')`
    ],
    [
      "edge_received_status_ids",
      `select entity_id as id from public.status_broadcasts status where exists (
        select 1 from jsonb_array_elements(coalesce(status.record->'recipients', '[]'::jsonb)) recipient
        where recipient->>'networkNodeId' in (select id from edge_recipient_node_ids))`
    ],
    [
      "edge_business_ids",
      `select business_id::text as id from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid
      union select id::text from public.businesses where id = nullif(${requestedBusiness}, '')::uuid
      union select business_id from public.cp2_staff_invitations where record->>'destination' = ${destination} and ${actorAccount} <> ''
      union select id::text from public.businesses where grogoni_id = ${storefront} or id::text = ${storefront}
      union select business_id::text from public.invoices where exists (
        select 1 from jsonb_array_elements(offer_fulfillment) line
        where line->'snapshot'->>'productBusinessId' in (select business_id::text from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid))
      union select business_id as id from edge_commerce_records
      union select record->>'principalBusinessId' from edge_commerce_records where record->>'principalBusinessId' is not null
      union select record->>'targetBusinessId' from edge_commerce_records where record->>'targetBusinessId' is not null
      ${targetBusinesses.length ? `union select id::text from public.businesses where id::text in (${sqlList(targetBusinesses)})` : ""}
      ${webhookScope}
      ${
        systemShopInScope
          ? // The id is a literal, so the tenant lock is taken even before the shop exists and two
            // first provisionings serialize. Any shop already holding the reserved Grogoni ID loads
            // too, so provisioning sees the collision instead of failing on the unique index.
            `union select ${escapeLiteral(systemShop.businessId)} union select id::text from public.businesses where grogoni_id = ${escapeLiteral(systemShop.grogoniId)}`
          : ""
      }
      ${path === "/buy/assistant" && typeof input.shoppingSessionId === "string" && uuid.test(input.shoppingSessionId) ? `union select b.id::text from public.businesses b join public.buyer_shopping_sessions shopping on shopping.account_id = ${actorAccount} and shopping.entity_id = ${escapeLiteral(input.shoppingSessionId)} cross join lateral jsonb_array_elements(coalesce(shopping.record->'pendingCheckout'->'items', '[]'::jsonb)) item where b.grogoni_id = item->>'sourceId' or b.id::text = item->>'sourceId'` : ""}
      ${
        // Paying an order (docs/commerce/payments.md): the buyer's own order's shop, the shop of
        // the buyer's own M-Pesa request, or, for Daraja's callback, the shop whose request holds
        // that one-time token's hash.
        buyOrderId !== null
          ? `union select business_id from public.buy_orders where entity_id = ${escapeLiteral(buyOrderId)} and account_id = ${actorAccount} and ${actorAccount} <> ''`
          : mpesaPaymentId !== null
            ? `union select business_id from public.cp2_mpesa_payments where entity_id = ${escapeLiteral(mpesaPaymentId)} and account_id = ${actorAccount} and ${actorAccount} <> ''`
            : payLinkToken !== null
              ? `union select business_id from public.cp2_pay_links where record->>'tokenHash' = encode(sha256(convert_to(${escapeLiteral(payLinkToken)}, 'UTF8')), 'hex')`
              : shopPageToken !== null
                ? `union select business_id from public.cp2_shop_pages where record->>'tokenHash' = encode(sha256(convert_to(${escapeLiteral(shopPageToken)}, 'UTF8')), 'hex')`
                : mpesaCallbackToken !== null
                  ? `union select business_id from public.cp2_mpesa_payments where record->>'callbackTokenHash' = encode(sha256(convert_to(${escapeLiteral(mpesaCallbackToken)}, 'UTF8')), 'hex')`
                  : ""
      }
      ${
        // The buyer's Nunua home (domains/commerce/buyer-home.ts) reads the invoices and payments
        // of the shops they ordered from: the 20 most recent.
        path === "/buy/home"
          ? `union select id from (select business_id as id, max(updated_at) last from public.buy_orders where account_id = ${actorAccount} and ${actorAccount} <> '' and business_id is not null group by business_id order by last desc limit 20) buyer_shops`
          : ""
      }
      ${
        // Approving an order (commerce.checkout) in Kazi: the request body holds only the approval
        // token, so the sellers come from the caller's own waiting action.
        approvalTokenHash !== ""
          ? `union select b.id::text from public.business_runtime_approvals approval
              cross join lateral jsonb_array_elements(case when approval.action->>'toolName' = 'commerce.checkout' and jsonb_typeof(approval.action->'input'->'items') = 'array' then approval.action->'input'->'items' else '[]'::jsonb end) item
              join public.businesses b on b.grogoni_id in (item->>'agentId', item->>'sourceId') or b.id::text in (item->>'agentId', item->>'sourceId')
              where approval.token_hash = ${escapeLiteral(approvalTokenHash)} and approval.actor_id = ${actorUser}`
          : ""
      }
      ${checkoutShops.length ? `union select id::text from public.businesses where grogoni_id in (${checkoutShops.join(",")}) or id::text in (${checkoutShops.join(",")})` : ""}
      ${path === "/buy/search" || path === "/buy/assistant" ? `union select id from (select b.id::text as id from public.businesses b where b.id <> ${escapeLiteral(systemShop.businessId)}::uuid and (position(lower(${search}) in lower(b.name)) > 0 or position(lower(${search}) in lower(b.grogoni_id)) > 0 or exists (select 1 from public.products p where p.business_id = b.id and position(lower(${search}) in lower(p.name)) > 0)) order by b.name, b.id limit 50) searched_businesses` : ""}`
    ],
    [
      "edge_conversation_ids",
      `select c.entity_id as id from public.cp2_conversations c where c.account_id = ${actorAccount}
       or (c.record->>'kind' <> 'personal' and coalesce(c.business_id,c.record->>'activeShopId') in (
         select business_id::text from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid))
       or exists (select 1 from public.cp2_conversation_participants p
         where p.record->>'conversationId' = c.entity_id and p.account_id = ${actorAccount}
         and (c.record->>'kind' = 'personal' or c.account_id = ${actorAccount}
           or coalesce(c.business_id,c.record->>'activeShopId') in (select business_id::text from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid)))
       ${
         smsWebhookBusinesses === null
           ? ""
           : // Delivery reports and incoming SMS for the connected shop's conversations.
             `or (c.record->>'kind' <> 'personal' and coalesce(c.business_id,c.record->>'activeShopId') in (${smsWebhookBusinesses}))`
       }`
    ],
    [
      // A sync pull, the inbox listing and a thread open each mark received messages delivered
      // and journal that to the conversation's shop staff, which needs the shop's memberships and
      // member users. A customer is not a member, so only for those reads: memberships and users
      // of the shops behind the caller's own shop conversations, and nothing else of those shops.
      "edge_conversation_shop_ids",
      request.method === "GET" && deliveringRead(path)
        ? `select coalesce(c.business_id, c.record->>'activeShopId') as id from public.cp2_conversations c
           where c.entity_id in (select id from edge_conversation_ids) and c.record->>'kind' <> 'personal'
             and coalesce(c.business_id, c.record->>'activeShopId') is not null`
        : `select null::text as id where false`
    ],
    [
      "edge_peer_account_ids",
      `select distinct p.account_id as id from public.cp2_conversation_participants p
       where p.record->>'conversationId' in (select id from edge_conversation_ids)
         and p.record->>'role' = 'account' and p.account_id is not null`
    ],
    [
      "edge_contact_user_ids",
      `select u.id::text as id from public.users u join public.accounts a on a.id = u.account_id
         where a.primary_auth_destination = ${escapeLiteral(recipient)} and ${escapeLiteral(recipient)} <> ''
       union select u.id::text from public.users u join public.cp2_network_nodes n on n.record->>'grogoniUserId' = u.id::text
         where n.user_id = nullif(${actorUser}, '') and n.record->>'sourceType' = 'phone_contact'
         and n.entity_id = ${escapeLiteral(recipient.startsWith("network-node:") ? recipient.slice("network-node:".length).trim() : "")}
       union select u.id::text from public.users u join public.cp2_network_nodes n on n.record->>'grogoniUserId' = u.id::text where n.user_id = nullif(${actorUser}, '')
       ${path === "/network" || path.startsWith("/network/") ? "union select u.id::text from public.users u join public.accounts a on a.id = u.account_id where a.status = 'active' and a.deleted_at is null" : ""}`
    ],
    [
      "edge_user_ids",
      `select id::text as id from public.users where account_id = nullif(${actorAccount}, '')::uuid
       union select user_id::text from public.business_memberships where business_id in (select id::uuid from edge_business_ids)`
    ],
    [
      "edge_identity_user_ids",
      `select id from edge_user_ids union select id from edge_contact_user_ids
       ${
         // Posting a status: the users of customers who turned this shop off, so a phone-only
         // contact who is one of them is recognised by number and skipped.
         request.method === "POST" && /^\/businesses\/[^/]+\/status-broadcasts$/u.test(path)
           ? `union select u.id::text from public.users u where u.account_id::text in (select account_id from public.cp2_broadcast_preferences where business_id = nullif(${requestedBusiness}, ''))`
           : ""
       }
       union select id::text from public.users where account_id::text in (select id from edge_peer_account_ids)
       union select user_id::text from public.business_memberships where business_id::text in (select id from edge_conversation_shop_ids)
      union select phone_holder.id::text from public.users phone_holder
      join public.accounts holder_account on holder_account.id = phone_holder.account_id
      where phone_holder.phone_number_e164 = ${claimedPhone}
      or (holder_account.primary_auth_channel = 'phone'
      and holder_account.primary_auth_destination in (${claimedPhone},
        (select phone_number_e164 from public.users where id = nullif(${actorUser}, '')::uuid)))`
    ],
    [
      "edge_account_ids",
      `select account_id::text as id from public.users where id in (select id::uuid from edge_identity_user_ids)`
    ],
    [
      // Only conversations the caller works in: their own, ones they take part in, and those of
      // shops they are a member of. Not a viewed storefront's or a searched shop's: runtime
      // checkpoints and execution events grow with every agent turn and are none of a
      // visitor's business.
      "edge_task_conversation_ids",
      `select entity_id as id from public.cp2_conversations where account_id = ${actorAccount}
      or business_id in (select business_id::text from public.business_memberships where user_id = nullif(${actorUser}, '')::uuid)
      union select record->>'conversationId' from public.cp2_conversation_participants where account_id = ${actorAccount} or user_id = ${actorUser}`
    ],
    [
      "edge_parent_ids",
      `select id from edge_conversation_ids
      union select id from edge_business_ids union select id from edge_user_ids union select id from edge_account_ids
      union select id::text from public.purchase_receipts where business_id in (select id::uuid from edge_business_ids)
      union select id::text from public.invoices where business_id in (select id::uuid from edge_business_ids)`
    ]
  ];
  // Binding edges lack tenant columns. Follow only authorized bindings instead of
  // dropping their model graph or loading every other tenant's installations.
  ctes.push(
    [
      "edge_runtime_binding_ids",
      `select entity_id as id from public.cp2_native_runtime_bindings
       where (account_id is null and business_id is null and user_id is null)
       or account_id = nullif(${actorAccount}, '')
       or business_id in (select id from edge_business_ids)`
    ],
    [
      "edge_runtime_roles",
      `select record from public.cp2_native_runtime_binding_models
       where record->>'runtimeBindingId' in (select id from edge_runtime_binding_ids)`
    ],
    [
      "edge_runtime_host_ids",
      `select entity_id as id from public.cp2_native_execution_hosts
       where ((account_id is null and business_id is null and user_id is null)
       or account_id = nullif(${actorAccount}, '')
       or business_id in (select id from edge_business_ids))
       and entity_id in (select record->>'executionHostId' from edge_runtime_roles)`
    ]
  );
  const accountTables = [
    "sessions",
    "account_pin_hashes",
    "mcp_access_tokens",
    "cp2_external_registry_connections"
  ];
  const businessTables = [
    "products",
    "customers",
    "suppliers",
    "sales_agents",
    "supplier_contact_links",
    "receipt_ocr_jobs",
    "purchase_receipts",
    "invoices",
    "payments",
    "device_trust"
  ];
  ctes.push(
    [
      "oauth_sessions",
      `select * from public.oauth_sessions where account_id = nullif(${actorAccount}, '')::uuid
       or state_hash = nullif(${oauthStateHash}, '')`
    ],
    [
      "accounts",
      "select * from public.accounts where id in (select id::uuid from edge_account_ids)"
    ],
    [
      "users",
      "select * from public.users where id in (select id::uuid from edge_identity_user_ids)"
    ],
    [
      "businesses",
      "select * from public.businesses where id in (select id::uuid from edge_business_ids) or id::text in (select id from edge_preference_business_ids)"
    ],
    [
      "business_memberships",
      "select * from public.business_memberships where business_id in (select id::uuid from edge_business_ids) or user_id in (select id::uuid from edge_user_ids) or business_id::text in (select id from edge_conversation_shop_ids)"
    ],
    [
      "receipt_line_items",
      "select * from public.receipt_line_items where receipt_id in (select id::uuid from edge_parent_ids)"
    ],
    [
      "invoice_items",
      "select * from public.invoice_items where invoice_id in (select id::uuid from edge_parent_ids)"
    ],
    [
      "account_sync_changes",
      `select * from public.account_sync_changes where account_id = nullif(${actorAccount}, '')::uuid`
    ]
  );
  for (const table of accountTables)
    ctes.push([
      table,
      `select * from public.${table} where account_id = nullif(${actorAccount}, '')::uuid`
    ]);
  for (const table of businessTables)
    ctes.push([
      table,
      `select * from public.${table} where business_id in (select id::uuid from edge_business_ids)`
    ]);
  for (const table of ["user_identities"])
    ctes.push([
      table,
      `select * from public.${table} where user_id in (select id::uuid from edge_user_ids)`
    ]);
  // Unauthenticated challenge routes retain only the requested challenge, not everyone's OTPs.
  const challenge = escapeLiteral(typeof input.challengeId === "string" ? input.challengeId : "");
  ctes.push([
    "otp_challenges",
    `select * from public.otp_challenges where id::text = ${challenge}
      or id::text in (select record->>'providerChallengeId' from public.cp2_auth_transactions
        where entity_id = ${escapeLiteral(typeof input.transactionId === "string" ? input.transactionId : "")}
        and account_id = nullif(${actorAccount}, '') and record->>'consumedAt' is null and (record->>'expiresAt')::timestamptz > now())`
  ]);
  const withClause = `with ${ctes.map(([name, sql]) => `${name} as (${sql})`).join(",\n")}`;
  const selectedModel =
    request.method === "PUT" &&
    /^\/v1\/conversations\/[^/]+\/model$/.test(path) &&
    typeof input.modelId === "string"
      ? input.modelId
      : "";
  const modelSelectionLock = selectedModel ? `edge:catalog-model:${selectedModel}` : undefined;
  let directPairLock: string | undefined;
  if (actor?.account_id && path === "/v1/conversations" && request.method === "POST" && recipient) {
    const peers = await client.query(
      `${withClause} select u.account_id::text as id from public.users u where u.id::text in (select id from edge_contact_user_ids)`
    );
    if (peers.rows.length === 1)
      directPairLock = `edge:direct:${[actor.account_id, peers.rows[0].id].sort().join(":")}`;
  }
  return {
    directPairLock,
    modelSelectionLock,
    /** Jane's Shop's dedicated provisioning transaction; see systemShopScopedRoute. */
    systemShopInScope,
    recoveryApprovalLock: recoveryApprovalLockKey(path, input, actor?.primary_auth_destination),
    accountId: actor?.account_id as string | undefined,
    withClause,
    predicate(key: keyof Cp2Snapshot) {
      if (key === "unifiedCommerceRecords")
        return "entity_id in (select entity_id from edge_commerce_records)";
      if (key === "agentSkills")
        return `record->>'kind' = 'publication' or record->>'scope' = 'SYSTEM'
        or (record->>'scope' = 'TENANT' and business_id in (select id from edge_business_ids))
        or (record->>'scope' = 'USER' and account_id = ${actorAccount} and ${actorAccount} <> '')`;
      if (globalCollections.has(key)) return "true";
      // Runtime task records carry taskId rather than tenant columns. Omitting their
      // head resets checkpoint allocation to version 1 on the next Edge request.
      if (runtimeTaskCollections.has(key))
        return "record->>'taskId' in (select id from edge_task_conversation_ids)";
      if (key === "nativeRuntimeBindingModels")
        return "record->>'runtimeBindingId' in (select id from edge_runtime_binding_ids)";
      if (key === "nativeRuntimeModels")
        return `entity_id in (select record->>'modelId' from edge_runtime_roles) or entity_id = ${escapeLiteral(selectedModel)}`;
      if (key === "nativeModelInstallations")
        return `record->>'executionHostId' in (select id from edge_runtime_host_ids)
          and exists (select 1 from edge_runtime_roles role
            where role.record->>'modelId' = cp2_native_model_installations.record->>'modelId'
            and role.record->>'executionHostId' = cp2_native_model_installations.record->>'executionHostId')`;
      if (key === "offlineMetadata")
        return "entity_id = 'server-sequence' or entity_id in (select 'business:' || id from edge_business_ids)";
      if (key === "otpChallenges") return "entity_id in (select id::text from otp_challenges)";
      if (key === "oauthSessions") return "entity_id in (select id::text from oauth_sessions)";
      if (key === "accounts") return "entity_id in (select id from edge_account_ids)";
      if (key === "users") return "entity_id in (select id from edge_identity_user_ids)";
      if (key === "conversations") return "entity_id in (select id from edge_conversation_ids)";
      if (key === "sessions") return `account_id = ${actorAccount}`;
      if (key === "pushSubscriptions")
        return `account_id = ${actorAccount} or account_id in (select id from edge_peer_account_ids) or account_id in (select u.account_id::text from public.users u where u.id::text in (select id from edge_user_ids))`;
      if (key === "e2eeDevices")
        return `account_id = ${actorAccount} or account_id in (select id from edge_peer_account_ids)`;
      if (key === "businesses")
        return "entity_id in (select id from edge_business_ids) or entity_id in (select id from edge_preference_business_ids)";
      if (key === "shopPresences") return "entity_id in (select id from edge_business_ids)";
      if (key === "networkNodes")
        return `user_id = nullif(${actorUser}, '') or entity_id in (select id from edge_recipient_node_ids)`;
      if (key === "statusBroadcasts")
        return "business_id in (select id from edge_business_ids) or entity_id in (select id from edge_received_status_ids)";
      // Only the checkpoints a reader can still need (checkpoint-retention.ts), not every
      // checkpoint of every conversation the caller works in.
      if (key === "runtimeHandoffs")
        return `task_id in (select id from edge_task_conversation_ids)
          and ${retainedRuntimeCheckpointSql("cp2_runtime_handoffs")}`;
      // Idempotency records are keyed by the caller's account and task (withIdempotency), so
      // only the caller's own unexpired rows can ever match, and only the named task's when the
      // request names one.
      if (key === "runtimeOperationDedup")
        return `account_id = ${actorAccount} and ${actorAccount} <> ''
          and record->>'createdAt' >= ${runtimeOperationDedupCutoffSql}
          ${dedupTask === null ? "" : `and task_id = ${escapeLiteral(dedupTask)}`}`;
      if (key === "authTransactions" && path.startsWith("/auth/recovery/device-approval/"))
        return recoveryApprovalTransactionScope(path, input, actorAccount, destination);
      if (key === "authTransactions" && typeof input.challengeId === "string")
        return `entity_id = ${escapeLiteral(input.challengeId)} or account_id = nullif(${actorAccount}, '')`;
      if (key === "passkeyCeremonies")
        return `entity_id = ${escapeLiteral(ceremony)} or account_id = nullif(${actorAccount}, '')`;
      return `${key === "nativeRuntimeAgents" || key === "nativeRuntimeBindings" ? "(account_id is null and business_id is null and user_id is null) or " : key === "nativeExecutionHosts" ? "entity_id in (select id from edge_runtime_host_ids) or " : ""}(account_id = ${actorAccount} and ${actorAccount} <> '')
        or business_id in (select id from edge_business_ids)
        or user_id in (select id from edge_user_ids)
        or parent_id in (select id from edge_parent_ids)
        ${conversationChildren.has(key) ? "or record->>'conversationId' in (select id from edge_conversation_ids)" : ""}
        ${taskColumn.has(key) ? `or ${taskColumn.get(key)} in (select id from edge_task_conversation_ids)` : ""}
        ${
          key === "auditEvents"
            ? `or record->'payload'->>'businessId' in (select id from edge_business_ids)
        or record->'payload'->'invoice'->>'businessId' in (select id from edge_business_ids)
        or record->'payload'->'product'->>'businessId' in (select id from edge_business_ids)
        or record->'payload'->'movement'->>'businessId' in (select id from edge_business_ids)`
            : ""
        }
        ${key === "networkInvites" ? `or record->>'fromUserId' = nullif(${actorUser}, '') or record->>'toUserId' = nullif(${actorUser}, '')` : ""}
        ${key === "staffInvitations" ? `or record->>'destination' = nullif(${destination}, '')` : ""}`;
    }
  };
}

/**
 * The one task a request's idempotent runtime operation can run on: the `/v1/runtime/:taskId`
 * path, or the `taskId` argument of a single MCP tool call (or a plain JSON body). Null when the
 * request names none or several (a JSON-RPC batch): then every unexpired record of the account
 * loads.
 */
/**
 * GET reads that mark another participant's messages delivered to the caller's device: the sync
 * pull, the inbox listing and a thread open (Cp2Store `listConversations`, `getConversation`).
 */
export function deliveringRead(path: string): boolean {
  return (
    path === "/v1/sync/changes" ||
    path === "/v1/conversations" ||
    (/^\/v1\/conversations\/[^/]+$/u.test(path) && path !== "/v1/conversations/recycle-bin")
  );
}

export function requestedRuntimeTask(path: string, input: Record<string, unknown>): string | null {
  const fromPath = path.match(/^\/v1\/runtime\/([^/]+)/)?.[1];
  if (fromPath !== undefined) {
    try {
      return decodeURIComponent(fromPath);
    } catch {
      return null;
    }
  }
  const params = input.params as { arguments?: { taskId?: unknown } } | undefined;
  const taskId = params?.arguments?.taskId ?? input.taskId;
  return typeof taskId === "string" && taskId.length > 0 ? taskId : null;
}

/**
 * Offline change sequence numbers are unique across every shop (cp2_offline_changes_sequence),
 * but a request loads only its own shops' changes and markers. `globalSequence` is the highest
 * sequence any shop has used (offlineSequenceHighWater): without it a shop allocated numbers
 * another shop already took and its write failed with 23505.
 */
export function prepareEdgeHydration(snapshot: Cp2Snapshot, globalSequence = 0): Cp2Snapshot {
  const hydrated = structuredClone(snapshot);
  const watermark = (snapshot.offlineMetadata ?? []).reduce(
    (max, entry) => Math.max(max, entry.sequence),
    globalSequence
  );
  hydrated.offlineMetadata = [
    {
      id: "server-sequence",
      sequence: (snapshot.offlineChanges ?? []).reduce(
        (max, entry) => Math.max(max, entry.sequence),
        watermark
      )
    }
  ];
  return hydrated;
}

export function prepareEdgePersistence(snapshot: Cp2Snapshot, baseline: Cp2Snapshot): Cp2Snapshot {
  const sequence = snapshot.offlineMetadata?.[0]?.sequence ?? 0;
  const metadata = new Map((baseline.offlineMetadata ?? []).map((entry) => [entry.id, entry]));
  const previousChanges = new Set((baseline.offlineChanges ?? []).map((entry) => entry.id));
  for (const change of snapshot.offlineChanges ?? []) {
    if (!previousChanges.has(change.id))
      metadata.set(`business:${change.businessId}`, {
        id: `business:${change.businessId}`,
        sequence
      });
  }
  snapshot.offlineMetadata = [...metadata.values()];
  return snapshot;
}

/** The highest offline change sequence any shop has used (one index lookup). */
export async function offlineSequenceHighWater(client: PoolClient): Promise<number> {
  const result = await client.query<{ sequence: string }>(
    `select (record->>'sequence')::bigint as sequence from cp2_offline_changes
     order by (record->>'sequence')::bigint desc limit 1`
  );
  return Number(result.rows[0]?.sequence ?? 0);
}

/**
 * Gives a request's new offline changes their final sequence numbers just before they are saved,
 * under a lock that every write creating offline changes takes, then reads the highest number in
 * use. Two shops writing at the same moment used to take the same next number (each request sees
 * only its own shops' changes) and the later commit failed with 23505. The lock is held only from
 * this point to commit, and only by requests that actually create offline changes. `assigned`
 * remembers the numbers given within this request, so a later save of the same request (whose
 * store still holds the provisional numbers) writes the same ones. Changes are standalone rows,
 * and a sync cursor a client already holds only gets lower than the final numbers, so it re-reads
 * them; it never skips one.
 */
export async function allocateOfflineSequences(
  client: PoolClient,
  next: Cp2Snapshot,
  previous: Cp2Snapshot,
  assigned: Map<string, number>
): Promise<void> {
  const known = new Set((previous.offlineChanges ?? []).map((change) => change.id));
  const changes = next.offlineChanges ?? [];
  for (const change of changes) {
    const sequence = assigned.get(change.id);
    if (sequence !== undefined) change.sequence = sequence;
  }
  const fresh = changes
    .filter((change) => !known.has(change.id) && !assigned.has(change.id))
    .sort((left, right) => left.sequence - right.sequence);
  if (fresh.length === 0) return;
  await client.query("select pg_advisory_xact_lock(hashtext('grogoni.cp2.offline_sequence'))");
  let sequence = await offlineSequenceHighWater(client);
  const metadata = new Map((next.offlineMetadata ?? []).map((entry) => [entry.id, entry]));
  for (const change of fresh) {
    sequence += 1;
    change.sequence = sequence;
    assigned.set(change.id, sequence);
    const key = `business:${change.businessId}`;
    metadata.set(key, { id: key, sequence: Math.max(metadata.get(key)?.sequence ?? 0, sequence) });
  }
  next.offlineMetadata = [...metadata.values()];
}

/**
 * Gives a request's new account sync journal rows (account_sync_changes) their final sequence
 * numbers just before they are saved. A request numbers them from what it loaded, which is safe
 * only while every writer of that account holds its account lock; the read marker, typing and
 * conversation settings routes no longer take that lock (edge-domain-routes.ts), and a write
 * also journals for other participants' accounts, which it never loads. Here, per account in a
 * fixed order, a lock held only from this point to commit (`edge:account-sync:<account>`) and
 * one index lookup of the highest stored number decide the numbers, so two writers never take the
 * same one (the journal's upsert would silently keep only the later row). Numbers only go up from
 * the provisional ones and commit in order, so a client cursor never skips a change. `assigned`
 * keeps the numbers given within this request for its later saves.
 */
export async function allocateAccountSyncSequences(
  client: PoolClient,
  next: Cp2Snapshot,
  previous: Cp2Snapshot,
  assigned: Map<string, number>
): Promise<void> {
  const known = new Set((previous.syncChanges ?? []).map((change) => change.cursor));
  for (const change of next.syncChanges ?? []) {
    const sequence = assigned.get(change.cursor);
    if (sequence !== undefined) change.sequence = sequence;
  }
  const fresh = (next.syncChanges ?? []).filter(
    (change) => !known.has(change.cursor) && !assigned.has(change.cursor)
  );
  if (fresh.length === 0) return;
  const byAccount = new Map<string, typeof fresh>();
  for (const change of fresh)
    byAccount.set(change.accountId, [...(byAccount.get(change.accountId) ?? []), change]);
  for (const accountId of [...byAccount.keys()].sort()) {
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `edge:account-sync:${accountId}`
    ]);
    const stored = await client.query<{ sequence: string | null }>(
      "select max(sequence) as sequence from account_sync_changes where account_id = $1",
      [accountId]
    );
    let sequence = Number(stored.rows[0]?.sequence ?? 0);
    for (const change of byAccount.get(accountId)!.sort((a, b) => a.sequence - b.sequence)) {
      sequence += 1;
      change.sequence = sequence;
      assigned.set(change.cursor, sequence);
    }
  }
}

/**
 * Trusted-device recovery approval (domains/recovery-approval). A request belongs to no account
 * until its owner approves it, so the account-scoped default would never load it:
 * - status: the browser's own request, by id.
 * - start: the open requests for the entered number, so the per-number cap holds.
 * - approver routes: the open requests for the signed-in owner's number.
 * The caller's own transactions still load, as everywhere else.
 */
export function recoveryApprovalTransactionScope(
  path: string,
  input: Record<string, unknown>,
  actorAccount: string,
  actorDestination: string
): string {
  const own = `(account_id = ${actorAccount} and ${actorAccount} <> '')`;
  const approvalRequest = "record->'metadata'->>'recoveryApprovalRequest' = 'true'";
  if (path === "/auth/recovery/device-approval/status")
    return typeof input.transactionId === "string" && uuid.test(input.transactionId)
      ? `entity_id = ${escapeLiteral(input.transactionId)} or ${own}`
      : own;
  if (path === "/auth/recovery/device-approval/start") {
    // Signed out: only requests no account has claimed yet. An approved request never loads here.
    const phone = approvalPhone(input.identifier);
    return phone === null
      ? own
      : `${own} or (${approvalRequest} and account_id is null and record->>'identifierValue' = ${escapeLiteral(phone)})`;
  }
  return `${own} or (${approvalRequest} and record->>'identifierValue' = ${actorDestination} and ${actorDestination} <> '')`;
}

function approvalPhone(value: unknown): string | null {
  return typeof value === "string" && /^\+[1-9]\d{6,14}$/u.test(value) ? value : null;
}

/**
 * One lock per phone number for every route that changes its approval requests. A signed-out
 * start resolves no account, so without this it ran unlocked: parallel starts all passed the
 * limits, and a stale write could undo a concurrent approval. Taken before the account lock, in
 * the same order on every route, so the two cannot deadlock.
 */
export function recoveryApprovalLockKey(
  path: string,
  input: Record<string, unknown>,
  actorDestination: string | null | undefined
): string | undefined {
  if (!path.startsWith("/auth/recovery/device-approval/")) return undefined;
  const phone =
    path === "/auth/recovery/device-approval/start"
      ? approvalPhone(input.identifier)
      : approvalPhone(actorDestination);
  return phone === null ? undefined : `edge:recovery-approval:${phone}`;
}

/** The number a phone-setting request will save, in the same form the store saves it. */
function canonicalClaimedPhone(path: string, input: Record<string, unknown>): string {
  if (
    (path !== "/account/phone" && path !== "/businesses") ||
    typeof input.phoneNumber !== "string"
  )
    return "";
  const country = input.country ?? input.phoneCountry;
  try {
    return normalizeOwnerPhoneNumber(input.phoneNumber, typeof country === "string" ? country : "")
      .e164;
  } catch {
    return ""; // The route refuses this number itself.
  }
}

/** The internal request path of Jane's Shop's dedicated provisioning transaction. */
export const systemShopProvisionPath = "/internal/system-shop/provision";

/**
 * Only the dedicated provisioning transaction (edge-domain-routes `ensureSystemShop`) loads Jane's
 * Shop by itself. Marketplace routes deliberately do not: adding the shop to their scope would make
 * every buyer search and catalogue page take Jane's tenant lock and hydrate her whole order
 * history. The public shop list reads it in SQL, the shared-catalogue browser derives it from the
 * seed plan, and checkout and storefront routes reach it by agent / Grogoni ID like any shop.
 */
export function systemShopScopedRoute(method: string, path: string): boolean {
  return method === "POST" && path === systemShopProvisionPath;
}
