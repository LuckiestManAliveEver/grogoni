/**
 * Agent jobs and action receipts (docs/agents/agent-jobs.md).
 *
 * A "job" is the merchant-facing name for one runtime turn that proposed or ran a tool: the shop's
 * helper is either waiting for the owner (a confirmation), has finished, or was blocked. A receipt
 * records what a finished tool changed in shop terms (stock 15 -> 10, a new customer) and, where
 * the change has a safe inverse, how to undo it.
 */

export type RuntimeActionChangeField =
  | "record"
  | "name"
  | "unit"
  | "quantity"
  | "buyingPrice"
  | "sellingPrice"
  | "phone"
  | "email"
  | "total"
  | "notes";

export interface RuntimeActionChange {
  entity: "product" | "customer" | "invoice";
  entityId: string;
  /** The record's name when the change was made, for display. */
  label: string;
  /** "record" means the whole record was created (before null) or removed (after null). */
  field: RuntimeActionChangeField;
  before: string | number | null;
  after: string | number | null;
}

export interface ProductRevertValues {
  name: string;
  unit: string;
  quantity: number;
  buyingPrice: number | null;
  sellingPrice: number | null;
}

export interface CustomerRevertValues {
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
}

/**
 * The inverse of a finished change. Every kind carries what the record looked like right after
 * the agent's change (`expected`/`quantityAfter`), so an undo refuses when someone has changed the
 * record since instead of silently overwriting that later work.
 */
export type RuntimeActionUndo =
  | {
      kind: "product.revert";
      productId: string;
      restore: ProductRevertValues;
      expected: ProductRevertValues;
    }
  | {
      kind: "product.stock_revert";
      productId: string;
      quantityBefore: number;
      quantityAfter: number;
    }
  | { kind: "product.remove_created"; productId: string; expected: ProductRevertValues }
  | {
      kind: "customer.revert";
      customerId: string;
      restore: CustomerRevertValues;
      expected: CustomerRevertValues;
    };

export interface RuntimeActionReceipt {
  toolName: string;
  changes: RuntimeActionChange[];
  /** Null when the change has no safe inverse (a deleted product, a sent message). */
  undo: RuntimeActionUndo | null;
  undoneAt: string | null;
  undoneBy: string | null;
}

export type AgentJobState = "waiting" | "done" | "blocked";

export interface AgentJobSummary {
  turnId: string;
  runtimeSessionId: string;
  conversationId: string | null;
  state: AgentJobState;
  toolName: string;
  /** The tool's plain name from the canonical registry (its Shop Hub label), when it has one. */
  label: { en: string; sw: string } | null;
  risk: "low" | "medium" | "high" | "critical";
  /** What the owner or customer asked, as typed. */
  message: string;
  /** The outside agent that asked, by its connection's name; null for the shop's own agent. */
  outsideAgent: string | null;
  /** What the helper answered. */
  response: string;
  createdAt: string;
  executedAt: string | null;
  /** Present while the job waits for the owner. */
  confirmationToken: string | null;
  receipt: RuntimeActionReceipt | null;
}

export interface AgentJobsView {
  jobs: AgentJobSummary[];
}

/** A privacy-preserving team activity row: no requester, chat, arguments or approval token. */
export interface TeamAgentWorkItem {
  label: { en: string; sw: string } | null;
  state: "done" | "blocked";
  occurredAt: string;
}

export interface TeamAgentWorkSummary {
  done: number;
  blocked: number;
  recent: TeamAgentWorkItem[];
}

export const agentJobListLimit = 50;

/**
 * Which jobs group a turn belongs to, or null for turns that are conversation rather than work: a
 * clarifying question, or a read-only lookup (listing products changes nothing in the shop).
 */
export function agentJobStateForTurn(input: {
  status: "completed" | "needs_confirmation" | "clarifying" | "blocked" | "rate_limited";
  toolName: string;
  readOnly: boolean;
  executedAt: string | null;
}): AgentJobState | null {
  if (input.readOnly || input.toolName === "unknown.clarify" || input.toolName === "") return null;
  if (input.status === "needs_confirmation") return "waiting";
  if (input.executedAt !== null) return "done";
  if (input.status === "blocked") return "blocked";
  return null;
}
