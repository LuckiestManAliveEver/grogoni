import { useEffect, useState } from "react";
import type {
  AgentInstructions,
  McpAccessTokenSummary,
  McpAgentActivity
} from "@grogoni/shared-types";

import { deleteJson, getJson } from "./api-helpers";
import { getErrorMessage } from "./chat-message-plumbing";
import { ConnectAgentForm } from "./ConnectAgentForm";
import { formatDate } from "./formatters";
import { delegableTools } from "./StandingDelegationsPanel";

/** What the shop agent may agree to on its own, in the owner's own numbers. */
export function shopAgentLimits(policy: AgentInstructions): string[] {
  return [
    policy.negotiationAllowed
      ? `Negotiates up to ${policy.maximumDiscountPercent}% off`
      : "Quotes catalogue prices only",
    policy.creditSalesAllowed
      ? `Offers credit up to ${policy.maximumCreditDays} ${policy.maximumCreditDays === 1 ? "day" : "days"}`
      : "No credit sales",
    policy.substituteOutOfStockAllowed ? "Suggests substitutes" : "No substitutes"
  ];
}

/** The owner's standing grants that are still in force, soonest to end first. */
export function activeStandingGrants(policy: AgentInstructions, now: Date) {
  return (policy.standingDelegations ?? [])
    .filter((grant) => new Date(grant.expiresAt).getTime() > now.getTime())
    .sort((left, right) => left.expiresAt.localeCompare(right.expiresAt))
    .map((grant) => ({
      ...grant,
      label: delegableTools.find((item) => item.tool === grant.toolName)?.label ?? grant.toolName
    }));
}

/**
 * Connected agents that can reach this shop now: unrevoked, unexpired MCP access tokens scoped to
 * this shop or to every shop of the account (shopId null).
 */
export function connectedAgentsForShop(
  tokens: readonly McpAccessTokenSummary[],
  businessId: string,
  now: Date
): McpAccessTokenSummary[] {
  return tokens.filter(
    (token) =>
      token.revokedAt === null &&
      new Date(token.expiresAt).getTime() > now.getTime() &&
      (token.shopId === null || token.shopId === businessId)
  );
}

function accessLabel(token: McpAccessTokenSummary): string {
  return token.scopes.includes("mcp:act") ? "Can read and act" : "Can read only";
}

/**
 * One place for every agent acting in the shop's name (docs/agents/agents-working-for-you.md):
 * the shop's own agent with its limits and standing grants, and each connected external agent
 * with its access, last use and a revoke, and the form that connects a new one. Changing what the
 * shop's own agent may do stays in the agent behaviour panels.
 */
export function AgentsWorkingForYouPanel(props: {
  businessId: string;
  businessName: string;
  agentName: string;
  agentStatus: "active" | "draft";
  instructionPolicy: AgentInstructions;
  onEditAgent: () => void;
  now?: Date;
}) {
  const now = props.now ?? new Date();
  const [tokens, setTokens] = useState<McpAccessTokenSummary[] | null>(null);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getJson<{ tokens: McpAccessTokenSummary[] }>("/v1/mcp/tokens")
      .then((response) => {
        if (live) setTokens(response.tokens);
      })
      .catch((error) => {
        if (live) {
          setTokens([]);
          setMessage(getErrorMessage(error));
        }
      });
    return () => {
      live = false;
    };
  }, []);

  async function revoke(token: McpAccessTokenSummary) {
    setRevoking(token.id);
    try {
      const revoked = await deleteJson<McpAccessTokenSummary>(
        `/v1/mcp/tokens/${encodeURIComponent(token.id)}`
      );
      setTokens((current) =>
        (current ?? []).map((item) => (item.id === revoked.id ? revoked : item))
      );
      setMessage(`${token.name} can no longer reach ${props.businessName}.`);
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setRevoking(null);
      setConfirming(null);
    }
  }

  const grants = activeStandingGrants(props.instructionPolicy, now);
  const connected = tokens === null ? null : connectedAgentsForShop(tokens, props.businessId, now);

  return (
    <div className="record-form agents-working-for-you">
      <div className="section-heading">
        <p className="eyebrow">Delegated authority</p>
        <h3>Agents working for {props.businessName}</h3>
        <p>
          Every agent here acts in your shop&apos;s name. Payments, messages to people, deletions
          and supplier orders always wait for you, whatever you allow below.
        </p>
      </div>

      <article className="agent-mandate-card" aria-label="Your shop's agent">
        <div className="agent-mandate-card-heading">
          <div>
            <strong>{props.agentName}</strong>
            <small>Your shop&apos;s own agent · answers buyers and their agents</small>
          </div>
          <span className={`agent-mandate-status ${props.agentStatus}`}>
            {props.agentStatus === "active" ? "Live" : "Draft"}
          </span>
        </div>
        <ul className="agent-mandate-facts">
          {shopAgentLimits(props.instructionPolicy).map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
        <p className="shell-note">
          {grants.length === 0
            ? "Asks you before every record change."
            : `Without asking: ${grants.map((grant) => grant.label.toLowerCase()).join(", ")}. First to end: ${formatDate(grants[0]!.expiresAt)}.`}
        </p>
        <button type="button" className="secondary" onClick={props.onEditAgent}>
          Change what it may do
        </button>
      </article>

      <section aria-label="Connected agents" className="agent-mandate-connected">
        <h4>Connected agents</h4>
        {connected === null ? (
          <p className="shell-note" role="status">
            Loading connected agents…
          </p>
        ) : connected.length === 0 ? (
          <p className="shell-note">No outside agent can reach this shop yet. Connect one below.</p>
        ) : (
          connected.map((token) => (
            <article className="agent-mandate-card" key={token.id} aria-label={token.name}>
              <div className="agent-mandate-card-heading">
                <div>
                  <strong>{token.name}</strong>
                  <small>
                    {accessLabel(token)} ·{" "}
                    {token.shopId === null ? "all your shops" : "this shop only"}
                  </small>
                </div>
                <span className="agent-mandate-status active">Connected</span>
              </div>
              <p className="shell-note">
                {token.lastUsedAt === null
                  ? "Never used"
                  : `Last used ${formatDate(token.lastUsedAt)}`}{" "}
                · Ends {formatDate(token.expiresAt)}
              </p>
              <ConnectedAgentActivity tokenId={token.id} />
              {confirming === token.id ? (
                <div className="compact-actions">
                  <button
                    type="button"
                    className="danger"
                    disabled={revoking === token.id}
                    aria-busy={revoking === token.id}
                    onClick={() => void revoke(token)}
                  >
                    {revoking === token.id ? "Revoking…" : `Yes, disconnect ${token.name}`}
                  </button>
                  <button type="button" className="secondary" onClick={() => setConfirming(null)}>
                    Keep it
                  </button>
                </div>
              ) : (
                <button type="button" className="secondary" onClick={() => setConfirming(token.id)}>
                  Disconnect
                </button>
              )}
            </article>
          ))
        )}
        <ConnectAgentForm
          businessId={props.businessId}
          businessName={props.businessName}
          onConnected={(token) => {
            setTokens((current) => [token, ...(current ?? [])]);
            setMessage("");
          }}
        />
      </section>
      {message.length > 0 ? (
        <p className="shell-note" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function ConnectedAgentActivity({ tokenId }: { tokenId: string }) {
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState<McpAgentActivity[] | null>(null);
  const [error, setError] = useState("");
  async function show() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setActivity(null);
    setError("");
    try {
      const response = await getJson<{ activity: McpAgentActivity[] }>(
        `/v1/mcp/tokens/${encodeURIComponent(tokenId)}/activity`
      );
      setActivity(response.activity);
    } catch {
      setError("Activity could not load. Close and try again.");
    }
  }
  return (
    <div>
      <button type="button" className="secondary" aria-expanded={open} onClick={() => void show()}>
        {open ? "Hide activity" : "View activity"}
      </button>
      {open ? (
        <div>
          {error ? (
            <p role="status">{error}</p>
          ) : activity === null ? (
            <p>Loading activity…</p>
          ) : activity.length === 0 ? (
            <p>No recorded activity yet.</p>
          ) : (
            <ul>
              {activity.map((item) => (
                <li key={item.id}>
                  {item.toolName} · {item.outcome === "responded" ? "Responded" : "Error"} ·{" "}
                  {formatDate(item.occurredAt)}
                </li>
              ))}
            </ul>
          )}
          <small>
            Activity is recorded from this feature’s release; tool inputs and results are not shown.
          </small>
        </div>
      ) : null}
    </div>
  );
}
