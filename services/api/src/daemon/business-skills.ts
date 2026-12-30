import { parseMarketplaceCommand, parseMerchantCommand } from "@grogoni/tool-core";
import type { Cp2Snapshot } from "../cp2/store.js";
import { createCp2Store } from "../cp2/store.js";
import type { DaemonTask } from "./task-store.js";
import { DaemonTaskError } from "./worker.js";

type BridgeInput = {
  task: DaemonTask;
  signal: AbortSignal;
  load: () => Promise<Cp2Snapshot>;
  send: (request: Request) => Promise<Response | null>;
};

/** Queue-owned identity is only a lookup key. The normal message route rechecks the live session
 * and business membership; no new principal, service-wide tool grant or execution engine is created. */
export async function executeDaemonBusinessSkill(
  input: BridgeInput & { businessId: string; message: string }
) {
  const bridge = await openBridge(input);
  const outcome = await postToShopAgent(input, bridge.sessionId, input.businessId, input.message);
  if (outcome.kind === "rejected") throw new DaemonTaskError("BUSINESS_SKILL_REJECTED", false);
  if (outcome.kind !== "answered") throw new DaemonTaskError("BUSINESS_SKILL_FAILED", false);
  return respond(outcome.text);
}

/**
 * A plain "My Assistant" message that is clearly a shop instruction (the shop runtime's own
 * deterministic parser recognises it with high confidence: "add 10 bags of sugar", "record a
 * payment of 5000 from Amina", "list shops in the marketplace") goes to the owner's shop agent, which has the tools.
 * It runs exactly as if the owner had typed it to that agent: the normal message route rechecks
 * the live PIN-verified session, membership, role, confirmations and standing delegations.
 *
 * Returns null when it does not apply (not an instruction, no single owned shop, or the shop
 * agent refused it), so My Assistant answers as usual.
 */
export async function forwardDaemonShopInstruction(input: BridgeInput & { message: string }) {
  if (!isShopInstruction(input.message)) return null;
  const { task } = input;
  if (!task.owner_user_id || task.payload.kind !== "agent" || !task.payload.conversation)
    return null;
  const bridge = await openBridge(input).catch(() => null);
  if (!bridge) return null;
  const owned = bridge.snapshot.memberships.filter(
    (membership) => membership.userId === task.owner_user_id && membership.role === "owner"
  );
  // With several shops only a look at the marketplace is the same from any of them.
  const market = parseMarketplaceCommand(input.message);
  if (owned.length === 0 || (owned.length > 1 && (market === null || market.kind === "copy")))
    return null;
  const business = bridge.snapshot.businesses.find((item) => item.id === owned[0]!.businessId);
  if (!business) return null;
  const outcome = await postToShopAgent(input, bridge.sessionId, business.id, input.message);
  if (outcome.kind === "answered") return respond(outcome.text);
  // Accepted, and the shop agent's own reply follows in this conversation.
  if (outcome.kind === "pending")
    return respond(`${business.name}'s assistant is on it; its reply will appear here.`);
  return null;
}

/** High confidence only, and not a how-to question ("how do I add a product?" is for My Assistant). */
export function isShopInstruction(message: string): boolean {
  const text = message.trim();
  if (!text || text.startsWith("/") || text.startsWith("#")) return false;
  // "What shops are in the marketplace?" is a question only the shop agent can look up.
  if (parseMarketplaceCommand(text) !== null) return true;
  if (/^(?:how|why|what\s+is|what's|explain|tell\s+me\s+about|can\s+you\s+explain)\b/iu.test(text))
    return false;
  const parsed = parseMerchantCommand(text);
  return parsed.intent !== "unknown" && parsed.nextAction.type !== "clarify";
}

async function openBridge(input: BridgeInput) {
  const { task } = input;
  if (!task.owner_user_id || task.payload.kind !== "agent" || !task.payload.conversation)
    throw new DaemonTaskError("SKILL_OWNER_CONTEXT_REQUIRED", false);
  const origin = task.payload.conversation;
  const snapshot = await input.load();
  const store = createCp2Store();
  store.hydrateSnapshot(snapshot);
  store.daemonConversationHistory(
    task.owner_user_id,
    origin.id,
    origin.clientMessageId,
    task.created_at
  );
  const session = snapshot.sessions.find(
    (s) =>
      s.userId === task.owner_user_id && s.pinVerifiedAt !== null && store.getSession(s.id) !== null
  );
  if (!session) throw new DaemonTaskError("SKILL_SESSION_REQUIRED", false);
  input.signal.throwIfAborted();
  return { snapshot, sessionId: session.id };
}

async function postToShopAgent(
  input: BridgeInput,
  sessionId: string,
  businessId: string,
  message: string
): Promise<
  | { kind: "answered"; text: string }
  | { kind: "pending" }
  | { kind: "rejected" }
  | { kind: "failed" }
> {
  const { task } = input;
  if (task.payload.kind !== "agent" || !task.payload.conversation) return { kind: "rejected" };
  const origin = task.payload.conversation;
  const response = await input.send(
    new Request("https://grogoni.com/v1/messages", {
      method: "POST",
      signal: input.signal,
      headers: { cookie: `grogoni_session=${sessionId}`, "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: origin.id,
        clientMessageId:
          Number(task.executions) > 0
            ? `daemon-skill:${task.id}:${task.executions}`
            : origin.clientMessageId,
        content: { type: "text", text: task.payload.message },
        agent: { businessId, message }
      })
    })
  );
  if (!response || !response.ok) return { kind: "rejected" };
  const result = (await response.json()) as {
    agentMessage?: { content?: { text?: string; prompt?: string } };
    processing?: { status?: string };
  };
  if (result.processing?.status === "pending") return { kind: "pending" };
  const text = result.agentMessage?.content?.text ?? result.agentMessage?.content?.prompt;
  return text && result.processing?.status === "completed"
    ? { kind: "answered", text }
    : { kind: "failed" };
}

function respond(message: string) {
  return {
    completion: {
      status: "available",
      outputText: JSON.stringify({ type: "response", message })
    }
  };
}
