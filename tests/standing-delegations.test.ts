import { describe, expect, it } from "vitest";
import type {
  AgentStandingDelegation,
  ConversationMessageSummary,
  ModelExecutionTarget
} from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import {
  coveringStandingDelegation,
  delegableRuntimeTools,
  intrinsicConfirmationOnly,
  normalizeStandingDelegations
} from "../services/api/src/cp2/domains/agent-runtime/standing-delegations";
import { runtimeToolRegistry } from "../packages/tool-core/src";
import type { ModelRuntimeAdapter } from "../services/api/src/inference/model-runtime";
import { createLocalDefaultCp2Store as createCp2Store } from "./fixtures/local-default-store";

/**
 * Standing delegations (docs/agents/delegated-authority.md): an owner pre-authorizes a bounded,
 * confirmation-gated tool; the API planner, not the model, decides whether a call is covered.
 */

const now = new Date("2026-12-02T08:00:00.000Z");
const inDays = (days: number, from = now) =>
  new Date(from.getTime() + days * 86_400_000).toISOString();
const grant = (overrides: Partial<AgentStandingDelegation> = {}) => ({
  id: "customers",
  toolName: "customer.create" as const,
  maxAmount: null,
  maxQuantity: null,
  expiresAt: inDays(30),
  ...overrides
});

describe("standing delegation rules (pure)", () => {
  it("never makes a money-moving, messaging, deleting or supplier-submitting tool delegable", () => {
    for (const tool of [
      "payment.record",
      "messaging.send",
      "commerce.checkout",
      "product.delete",
      "procurement.submit",
      "receipt.confirm",
      "document_import.confirm"
    ])
      expect(delegableRuntimeTools).not.toContain(tool);
    for (const tool of delegableRuntimeTools) {
      expect(runtimeToolRegistry[tool].requiresConfirmation).toBe(true);
      expect(runtimeToolRegistry[tool].risk).not.toBe("critical");
    }
    expect(() =>
      normalizeStandingDelegations([grant({ toolName: "payment.record" as never })], {
        actorId: "owner",
        now,
        previous: []
      })
    ).toThrow(/cannot be delegated/);
  });

  it("validates expiry and limits, and stamps grantor and time on the server", () => {
    const context = { actorId: "owner-1", now, previous: [] };
    const [saved] = normalizeStandingDelegations(
      [{ ...grant(), grantedBy: "someone-else", grantedAt: "2020-01-01T00:00:00.000Z" }],
      context
    );
    expect(saved).toMatchObject({ grantedBy: "owner-1", grantedAt: now.toISOString() });
    // Re-saving the same terms later keeps the original grant; changed terms are a new grant.
    const later = new Date(now.getTime() + 60_000);
    const [kept] = normalizeStandingDelegations([grant()], {
      actorId: "manager-2",
      now: later,
      previous: [saved!]
    });
    expect(kept).toMatchObject({ grantedBy: "owner-1", grantedAt: now.toISOString() });
    const [changed] = normalizeStandingDelegations([grant({ maxQuantity: 3 })], {
      actorId: "manager-2",
      now: later,
      previous: [saved!]
    });
    expect(changed).toMatchObject({ grantedBy: "manager-2", grantedAt: later.toISOString() });
    for (const bad of [
      grant({ expiresAt: inDays(-1) }),
      grant({ expiresAt: inDays(400) }),
      grant({ expiresAt: "soon" }),
      grant({ maxAmount: -5 }),
      grant({ id: "" })
    ])
      expect(() => normalizeStandingDelegations([bad], context)).toThrow();
    expect(() => normalizeStandingDelegations([grant(), grant()], context)).toThrow(/unique/);
  });

  it("covers a call only within its limits and before expiry", () => {
    const policy = {
      standingDelegations: [
        {
          ...grant({ id: "invoices", toolName: "invoice.draft", maxAmount: 1000, maxQuantity: 5 }),
          grantedBy: "owner",
          grantedAt: now.toISOString()
        }
      ]
    };
    const invoice = (unitPrice: number, quantity: number) => ({
      customerName: "Amina",
      items: [{ productId: "p1", quantity, unitPrice }]
    });
    expect(coveringStandingDelegation(policy, "invoice.draft", invoice(900, 5), now)?.id).toBe(
      "invoices"
    );
    expect(coveringStandingDelegation(policy, "invoice.draft", invoice(1001, 1), now)).toBeNull();
    expect(coveringStandingDelegation(policy, "invoice.draft", invoice(10, 6), now)).toBeNull();
    expect(
      coveringStandingDelegation(policy, "invoice.draft", invoice(10, 1), new Date(inDays(31)))
    ).toBeNull();
    expect(coveringStandingDelegation(policy, "customer.create", { name: "A" }, now)).toBeNull();
  });

  it("never lifts a stricter gate than the tool's own", () => {
    const base = { definition: runtimeToolRegistry["customer.create"] };
    expect(intrinsicConfirmationOnly(base)).toBe(true);
    expect(intrinsicConfirmationOnly({ ...base, liveVoice: true })).toBe(false);
    expect(intrinsicConfirmationOnly({ ...base, channelDelegation: {} })).toBe(false);
    expect(intrinsicConfirmationOnly({ ...base, portableSkill: {} })).toBe(false);
    expect(
      intrinsicConfirmationOnly({ ...base, skillBinding: { requiredConfirmationLevel: "owner" } })
    ).toBe(false);
    // The default binding for a gated tool is "explicit": the tool's own gate, which a grant lifts.
    expect(
      intrinsicConfirmationOnly({
        ...base,
        skillBinding: { requiredConfirmationLevel: "explicit" }
      })
    ).toBe(true);
    // A read-only tool never needs a grant.
    expect(
      intrinsicConfirmationOnly({ ...base, definition: runtimeToolRegistry["products.list"] })
    ).toBe(false);
  });
});

describe("standing delegations through the real API and runtime", () => {
  it("acts without asking only while an owner's grant covers the call, and audits every change", async () => {
    const t = await setup(
      JSON.stringify({
        type: "tool",
        toolName: "customer.create",
        input: { name: "Amina Wanjiru" },
        reason: "The owner asked to add a customer."
      })
    );
    // No delegation: the tool's own gate holds and nothing is written. The reply says why.
    await t.ask("deleg-ask-00001", "Add Amina Wanjiru as a customer");
    expect(t.lastPlan()).toMatchObject({
      status: "needs_confirmation",
      approvalReason: { kind: "no_standing_grant" }
    });
    expect(t.lastTurnResponse()).toContain(
      "An owner or manager can let me do this without asking, in Agent settings."
    );
    expect(t.customers()).toHaveLength(0);

    // The owner grants standing authority for adding customers.
    const saved = await t.saveDelegations([grant()]);
    expect(saved.statusCode, saved.body).toBe(200);
    const [stored] = t.profile().instructionPolicy.standingDelegations!;
    expect(stored).toMatchObject({ toolName: "customer.create", grantedBy: t.ownerUserId });
    expect(t.audit("agent_profile.standing_delegations_changed")).toHaveLength(1);

    await t.ask("deleg-ask-00002", "Add Amina Wanjiru as a customer");
    expect(t.lastPlan()).toMatchObject({
      status: "safe_to_execute",
      standingDelegationId: "customers"
    });
    expect(t.lastPlan()?.executedAt).not.toBeNull();
    expect(t.lastPlan()?.approvalReason).toBeUndefined();
    expect(t.customers().map((customer) => customer.name)).toContain("Amina Wanjiru");

    // An unrelated profile save keeps the grant; an explicit empty list revokes it.
    await t.saveProfile({ name: "Duka Agent" });
    expect(t.profile().instructionPolicy.standingDelegations).toHaveLength(1);
    await t.saveDelegations([]);
    expect(t.profile().instructionPolicy.standingDelegations).toBeUndefined();
    expect(t.audit("agent_profile.standing_delegations_changed").at(-1)?.payload).toMatchObject({
      revoked: ["customers"]
    });
    await t.ask("deleg-ask-00003", "Add Amina Wanjiru as a customer");
    expect(t.lastPlan()).toMatchObject({ status: "needs_confirmation" });

    // A tool that always needs confirmation is refused, not silently stored.
    const refused = await t.saveDelegations([grant({ toolName: "payment.record" as never })]);
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: "standing_delegation_tool_not_delegable" });
    await t.close();
  });
});

const modelId = "qwen2.5-0.5b-android";

async function setup(proposal: string) {
  const adapter: ModelRuntimeAdapter = {
    provider: "test",
    executionTarget: "backend",
    async canRun() {
      return { available: true, errorCode: null, message: null };
    },
    async healthCheck() {
      return {
        available: true,
        modelId,
        provider: "test",
        executionTarget: "backend",
        latencyMs: 4,
        responsePreview: "GROGONI_MODEL_OK",
        errorCode: null,
        message: null,
        retryable: false
      };
    },
    async generate() {
      return {
        text: proposal,
        modelId,
        provider: "test",
        executionTarget: "backend",
        latencyMs: 3
      };
    }
  };
  const store = createCp2Store({
    modelRuntimeAdapterResolver: ({ modelId: requested }) =>
      requested === modelId ? adapter : undefined
  });
  const app = buildApi({ cp2: { store } });
  const json = (cookie?: string) => ({
    "content-type": "application/json",
    ...(cookie ? { cookie } : {})
  });
  const signup = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: json(),
    payload: JSON.stringify({ method: "phone", contact: "+254700077311", pin: "3927" })
  });
  const header = signup.headers["set-cookie"];
  const cookie = (Array.isArray(header) ? header[0] : header)!.split(";")[0]!;
  const ownerUserId = signup.json<{ user: { id: string } }>().user.id;
  const business = await app.inject({
    method: "POST",
    url: "/businesses",
    headers: json(cookie),
    payload: JSON.stringify({ name: "Delegation Shop", language: "en" })
  });
  const businessId = business.json<{ business: { id: string } }>().business.id;
  const activation = await app.inject({
    method: "POST",
    url: `/api/agents/${businessId}/models/${modelId}/activate`,
    headers: json(cookie),
    payload: JSON.stringify({
      shopId: businessId,
      executionTarget: "backend" as ModelExecutionTarget,
      executionMode: "LOCAL_FIRST",
      costResponsibility: "merchant",
      permissions: { allowRemoteShopDevice: false }
    })
  });
  expect(activation.statusCode).toBe(200);
  const conversationId = (
    await app.inject({ method: "GET", url: "/v1/conversations", headers: { cookie } })
  ).json<{ conversations: Array<{ id: string }> }>().conversations[0]!.id;
  const sessionId = decodeURIComponent(cookie.split("=")[1]!);
  const profile = () => store.getAgentProfile({ sessionId, businessId });
  const put = (body: Record<string, unknown>) =>
    app.inject({
      method: "PUT",
      url: `/businesses/${businessId}/agent-profile`,
      headers: json(cookie),
      payload: JSON.stringify(body)
    });
  return {
    ownerUserId,
    profile,
    async ask(clientMessageId: string, text: string) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/messages",
        headers: json(cookie),
        payload: JSON.stringify({
          conversationId,
          clientMessageId,
          content: { type: "text", text },
          clientTimestamp: new Date().toISOString(),
          agent: { businessId, message: text }
        })
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<ConversationMessageSummary>();
    },
    lastPlan: () =>
      store
        .snapshot()
        .runtimeTurns.filter((turn) => turn.businessId === businessId)
        .at(-1)?.plan,
    lastTurnResponse: () =>
      store
        .snapshot()
        .runtimeTurns.filter((turn) => turn.businessId === businessId)
        .at(-1)?.response,
    customers: () =>
      store.snapshot().customers.filter((customer) => customer.businessId === businessId),
    saveDelegations(standingDelegations: unknown[]) {
      const current = profile();
      const { standingDelegations: _drop, ...policy } = current.instructionPolicy;
      void _drop;
      return put({ ...current, instructionPolicy: { ...policy, standingDelegations } });
    },
    saveProfile(changes: Record<string, unknown>) {
      const { instructionPolicy: _policy, ...rest } = profile();
      void _policy;
      return put({ ...rest, ...changes });
    },
    audit: (type: string) => store.snapshot().auditEvents.filter((event) => event.type === type),
    close: () => app.close()
  };
}
