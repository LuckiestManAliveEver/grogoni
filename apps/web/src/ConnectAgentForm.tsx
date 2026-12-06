import { useState } from "react";
import type {
  McpAccessScope,
  McpAccessTokenCreated,
  McpAccessTokenSummary
} from "@grogoni/shared-types";

import { postJson } from "./api-helpers";
import { getErrorMessage } from "./chat-message-plumbing";
import { readApiBaseUrl } from "./lib/api";
import { copyTextToClipboard } from "./misc-browser-utils";

/** How long a new connection lasts: 30 days, the same as the API's own limit for these secrets. */
export const agentConnectionLifetimeSeconds = 2_592_000;

/** The shop's MCP address an outside agent connects to. */
export function shopConnectionUrl(businessId: string, apiBaseUrl = readApiBaseUrl()): string {
  return `${apiBaseUrl}/mcp?shopId=${encodeURIComponent(businessId)}`;
}

/** What an MCP client needs: the shop's address and the secret as a Bearer credential. */
export function agentConnectionConfiguration(url: string, secret: string): string {
  return JSON.stringify(
    {
      transport: "streamable-http",
      url,
      headers: { Authorization: `Bearer ${secret}` }
    },
    null,
    2
  );
}

/**
 * Connect an outside agent (any MCP client) to this shop: a named, 30-day connection that can
 * read and, with the owner PIN, act. The secret is shown once, here, and never again.
 */
export function ConnectAgentForm(props: {
  businessId: string;
  businessName: string;
  onConnected: (token: McpAccessTokenSummary) => void;
}) {
  const [name, setName] = useState("");
  const [canRead, setCanRead] = useState(true);
  const [canAct, setCanAct] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState<{ name: string; secret: string } | null>(null);
  const url = shopConnectionUrl(props.businessId);
  const scopes: McpAccessScope[] = [
    ...(canRead ? (["mcp:read"] as const) : []),
    ...(canAct ? (["mcp:act"] as const) : [])
  ];
  const pinValid = /^\d{4}$/u.test(pin);
  const ready =
    name.trim().length >= 3 && scopes.length > 0 && (canAct ? pinValid : pin === "" || pinValid);

  async function connect() {
    setBusy(true);
    setMessage("");
    try {
      // The API only lets a PIN-verified session create a connection (when the account has a PIN).
      if (pin !== "") await postJson<{ verified: boolean }>("/auth/pin/verify", { pin });
      const result = await postJson<McpAccessTokenCreated>("/v1/mcp/tokens", {
        name: name.trim(),
        scopes,
        shopId: props.businessId,
        expiresInSeconds: agentConnectionLifetimeSeconds
      });
      setCreated({ name: result.token.name, secret: result.accessToken });
      props.onConnected(result.token);
      setName("");
      setPin("");
      setCanAct(false);
    } catch (error) {
      const text = getErrorMessage(error);
      setMessage(
        /pin/iu.test(text) && pin === "" ? "Enter your owner PIN to connect an agent." : text
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await copyTextToClipboard(value);
      setMessage(`${label} copied.`);
    } catch (error) {
      setMessage(getErrorMessage(error));
    }
  }

  if (created !== null) {
    const configuration = agentConnectionConfiguration(url, created.secret);
    return (
      <div className="agent-connect-result" role="status">
        <strong>{created.name} is connected</strong>
        <p className="shell-note">
          Paste these into your agent app as a remote MCP server. The secret is shown only once:
          copy it now.
        </p>
        <span>Shop link</span>
        <code>{url}</code>
        <span>30-day connection secret — shown only once</span>
        <code>{created.secret}</code>
        <div className="compact-actions">
          <button type="button" className="secondary" onClick={() => void copy(url, "Shop link")}>
            Copy shop link
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => void copy(created.secret, "Connection secret")}
          >
            Copy secret
          </button>
          <button type="button" onClick={() => void copy(configuration, "Configuration")}>
            Copy configuration
          </button>
        </div>
        <button type="button" className="secondary" onClick={() => setCreated(null)}>
          Done
        </button>
        {message.length > 0 ? <p className="shell-note">{message}</p> : null}
      </div>
    );
  }

  return (
    <form
      className="agent-connect-form"
      aria-label="Connect an agent"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) void connect();
      }}
    >
      <h4>Connect an agent</h4>
      <p className="shell-note">
        Any MCP-capable agent app can work for {props.businessName} with the access you give it
        here. Payments, messages to people, deletions and supplier orders still wait for you.
      </p>
      <label>
        Name
        <input
          value={name}
          maxLength={80}
          placeholder="e.g. Stock bot"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="toggle-field">
        <input
          type="checkbox"
          checked={canRead}
          onChange={(event) => setCanRead(event.target.checked)}
        />
        Read shop data and incoming orders
      </label>
      <label className="toggle-field">
        <input
          type="checkbox"
          checked={canAct}
          onChange={(event) => setCanAct(event.target.checked)}
        />
        Sync catalogue changes and update order status
      </label>
      <label>
        Owner PIN{canAct ? "" : " (if you have one)"}
        <input
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          maxLength={4}
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/gu, ""))}
        />
      </label>
      <button type="submit" disabled={!ready || busy} aria-busy={busy}>
        {busy ? "Connecting…" : "Connect for 30 days"}
      </button>
      {message.length > 0 ? (
        <p className="shell-note" role="status">
          {message}
        </p>
      ) : null}
    </form>
  );
}
