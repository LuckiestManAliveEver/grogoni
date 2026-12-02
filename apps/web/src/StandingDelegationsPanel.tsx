import { useState } from "react";
import type { AgentStandingDelegation, RuntimeToolName } from "@grogoni/shared-types";
import type { AgentPolicyPanelProps } from "./AgentPolicyPanels";

/** Mirrors `delegableRuntimeTools` on the server, which is what actually enforces the list. */
export const delegableTools: { tool: RuntimeToolName; label: string }[] = [
  { tool: "product.update" as RuntimeToolName, label: "Update products" },
  { tool: "product.field.add" as RuntimeToolName, label: "Add product fields" },
  { tool: "customer.create" as RuntimeToolName, label: "Add customers" },
  { tool: "customer.update" as RuntimeToolName, label: "Update customers" },
  { tool: "supplier.create" as RuntimeToolName, label: "Add suppliers" },
  { tool: "supplier.update" as RuntimeToolName, label: "Update suppliers" },
  { tool: "invoice.draft" as RuntimeToolName, label: "Draft invoices" },
  { tool: "receipt.scan" as RuntimeToolName, label: "Read receipts" }
];
const maxGrants = 12;
const dayMs = 24 * 60 * 60 * 1000;

function toolLabel(tool: string) {
  return delegableTools.find((item) => item.tool === tool)?.label ?? tool;
}

function optionalNumber(value: string): number | null {
  const parsed = Number(value);
  return value.trim() === "" || !Number.isFinite(parsed) || parsed < 0 ? null : parsed;
}

/** A new grant; the server replaces grantedBy/grantedAt with the saving user and time. */
export function newStandingDelegation(input: {
  tool: RuntimeToolName;
  maxAmount: string;
  maxQuantity: string;
  days: number;
  now?: Date;
}): AgentStandingDelegation {
  const now = input.now ?? new Date();
  return {
    id: `grant-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    toolName: input.tool,
    maxAmount: optionalNumber(input.maxAmount),
    maxQuantity: optionalNumber(input.maxQuantity),
    expiresAt: new Date(now.getTime() + input.days * dayMs).toISOString(),
    grantedBy: "",
    grantedAt: now.toISOString()
  };
}

/**
 * Lets an owner or manager pre-authorise record-keeping actions so the shop agent stops asking
 * each time (docs/agents/delegated-authority.md). Grants are saved with the agent profile and
 * enforced by the planner; anything that moves money or messages people always asks.
 */
export function StandingDelegationsPanel({
  draftAgent,
  isEditing,
  updateAgent
}: AgentPolicyPanelProps) {
  const grants = draftAgent.instructionPolicy.standingDelegations ?? [];
  const [tool, setTool] = useState<RuntimeToolName>(delegableTools[0]!.tool);
  const [maxAmount, setMaxAmount] = useState("");
  const [maxQuantity, setMaxQuantity] = useState("");
  const [days, setDays] = useState(30);
  const now = Date.now();

  function save(next: AgentStandingDelegation[]) {
    updateAgent({
      instructionPolicy: { ...draftAgent.instructionPolicy, standingDelegations: next }
    });
  }

  return (
    <div className="record-form agent-runtime-panel standing-delegations">
      <div className="section-heading">
        <p className="eyebrow">Delegated authority</p>
        <h3>Things your agent can do without asking</h3>
        <p>
          Your agent asks before changing records. Allow routine changes here, with limits and an
          end date. Payments, messages to people, deletions and supplier orders always ask.
        </p>
      </div>
      {grants.length === 0 ? (
        <p className="standing-delegations-empty">Your agent asks before every change.</p>
      ) : (
        <ul className="standing-delegations-list">
          {grants.map((grant) => {
            const expired = Date.parse(grant.expiresAt) <= now;
            return (
              <li key={grant.id}>
                <span>
                  <strong>{toolLabel(grant.toolName)}</strong>
                  {grant.maxAmount !== null ? ` · up to ${grant.maxAmount.toLocaleString()}` : ""}
                  {grant.maxQuantity !== null ? ` · at most ${grant.maxQuantity} at a time` : ""}
                  {` · ${expired ? "ended" : "until"} ${new Date(grant.expiresAt).toLocaleDateString()}`}
                </span>
                {isEditing ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => save(grants.filter((item) => item.id !== grant.id))}
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {isEditing && grants.length < maxGrants ? (
        <div className="runtime-field-grid">
          <label>
            Allow
            <select
              value={tool}
              onChange={(event) => setTool(event.target.value as RuntimeToolName)}
            >
              {delegableTools.map((item) => (
                <option key={item.tool} value={item.tool}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Largest amount (optional)
            <input
              inputMode="decimal"
              value={maxAmount}
              onChange={(event) => setMaxAmount(event.target.value)}
            />
          </label>
          <label>
            Largest quantity (optional)
            <input
              inputMode="numeric"
              value={maxQuantity}
              onChange={(event) => setMaxQuantity(event.target.value)}
            />
          </label>
          <label>
            For
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={365}>1 year</option>
            </select>
          </label>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              save([...grants, newStandingDelegation({ tool, maxAmount, maxQuantity, days })]);
              setMaxAmount("");
              setMaxQuantity("");
            }}
          >
            Allow
          </button>
        </div>
      ) : null}
      {!isEditing && grants.length > 0 ? (
        <p className="standing-delegations-hint">Choose Edit to add or revoke.</p>
      ) : null}
    </div>
  );
}
