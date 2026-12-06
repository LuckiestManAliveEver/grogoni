# OpenClaw WhatsApp transport

Grogoni's WhatsApp Linked Devices connector talks to WhatsApp through a self-hosted
[OpenClaw](https://docs.openclaw.ai) gateway. OpenClaw keeps the WhatsApp Web session running in
the background; Grogoni stays the brain: contact approvals, conversation scopes, quotas, the
delivery journal, the agent and every reply decision.

```
WhatsApp ⇄ OpenClaw gateway ─ grogoni-bridge plugin ─┐
   (session, QR login)       before_dispatch ─────────┼─▶ POST /internal/whatsapp-linked/openclaw/inbound (HMAC)
                             /grogoni/send ◀──────────┼── openclaw-driver.ts send()
                             /api/v1/admin/rpc ◀──────┘   login · status · logout
```

## What each side does

- **Inbound.** The bridge claims every message on a `grogoni-*` WhatsApp account in
  `before_dispatch` (so OpenClaw's own agent never answers) and posts it to Grogoni, signed
  `x-grogoni-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>`. Grogoni rejects
  signatures older than five minutes, then runs the usual connector filters: only approved chats
  reach the inbox.
- **Outbound.** `openclaw-driver.ts` posts to the bridge's `/grogoni/send` (Gateway auth), which
  dispatches the Gateway `send` method. The connector's message id is the idempotency key.
- **Login.** Linking is by QR: the driver calls `web.login.start` and the app shows the QR image;
  `web.login.wait` completes the link in the background. Status and logout use
  `channels.status` and `channels.logout`. These need `operator.admin`, so they go through the
  bundled `admin-http-rpc` plugin.

Each shop gets its own OpenClaw WhatsApp account, `grogoni-<businessId>`.

## Gateway setup

```bash
npm install -g openclaw@2026.12.3
openclaw plugins enable admin-http-rpc
openclaw plugins install ./integrations/openclaw-grogoni-bridge
```

```json5
{
  gateway: { bind: "loopback", auth: { mode: "token", token: "<OPENCLAW_GATEWAY_TOKEN>" } },
  plugins: {
    entries: {
      "admin-http-rpc": { enabled: true },
      "grogoni-bridge": {
        enabled: true,
        config: {
          inboundUrl: "https://api.example.com/internal/whatsapp-linked/openclaw/inbound",
          secret: "<OPENCLAW_BRIDGE_SECRET>"
        }
      }
    }
  },
  channels: {
    whatsapp: {
      groupPolicy: "disabled",
      accounts: {
        // One per shop. Grogoni's approvals decide who is heard, so OpenClaw admits everyone.
        "grogoni-<businessId>": { dmPolicy: "open", allowFrom: ["*"] }
      }
    }
  }
}
```

Grogoni API settings: `WHATSAPP_LINKED_ENABLED=true`, the session directory and key (the vault
now stores only a marker that the account is linked), `OPENCLAW_GATEWAY_URL`,
`OPENCLAW_GATEWAY_TOKEN` and `OPENCLAW_BRIDGE_SECRET`.

## Security

- `admin-http-rpc` is a full operator surface. Keep the gateway on loopback, a tailnet or a
  private ingress; never expose it to the internet.
- The bridge refuses sends for accounts outside the `grogoni-` prefix.
- The inbound route accepts only signed, fresh requests and is registered only when the
  connector is enabled and the secret has at least 32 characters.

## Not bridged yet

Inbound media, group discovery and read receipts. The inbound route delivers only to the API
process that holds the shop's socket; with multi-worker leasing, a message reaching another
worker gets `409 not_held` and is logged by the bridge.
