# OpenClaw WhatsApp transport

Grogoni talks to WhatsApp through a self-hosted [OpenClaw](https://docs.openclaw.ai) gateway, on
every platform. OpenClaw keeps each shop's WhatsApp Web session running in the background.
Grogoni stays the brain: contact approvals, conversation scopes, quotas, the delivery journal,
the agent and every reply decision. The PWA shows the same WhatsApp screen on Android, iOS and
desktop; nothing WhatsApp-specific runs on the phone.

Each shop gets its own OpenClaw WhatsApp account, `grogoni-<businessId>`.

## Two host modes, one bridge

The same `grogoni-bridge` plugin (`integrations/openclaw-grogoni-bridge`) serves both.

|                                    | Connector mode                                                    | Relay mode                                                |
| ---------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| Grogoni host                       | Persistent Node API, `WHATSAPP_LINKED_ENABLED=true`               | Supabase Edge, or any API without the connector           |
| Who calls whom                     | Grogoni calls the gateway (login, send); the bridge posts inbound | The bridge polls Grogoni; Grogoni never calls the gateway |
| Gateway reachability               | Grogoni must reach the gateway privately                          | Outbound only: the gateway can sit behind NAT             |
| Assistant replies, delegated tools | Yes                                                               | Not yet (inbox replies only)                              |
| Code                               | `openclaw-driver.ts` behind the connector                         | `gateway-host.ts` over the durable device outbox          |

```
Connector mode                                  Relay mode
WhatsApp ⇄ OpenClaw ─ bridge                    WhatsApp ⇄ OpenClaw ─ bridge
  before_dispatch ──▶ /internal/…/openclaw/inbound   before_dispatch ──▶ /internal/…/openclaw/inbound
  /grogoni/send ◀── openclaw-driver send()           poll loop ──▶ /internal/…/gateway/poll
  /api/v1/admin/rpc ◀── login · status · logout          ◀── link · logout · sends
                                                      ──▶ /gateway/qr, /gateway/ack
```

Every request from the bridge to Grogoni is signed:
`x-grogoni-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>`, rejected after five
minutes. Inbound messages from chats the owner has not approved are dropped.

### Linking

The owner taps Connect WhatsApp. In connector mode Grogoni calls `web.login.start`; in relay mode
the next poll tells the bridge to call it. Either way the QR image appears in the app, the owner
scans it in WhatsApp → Linked devices, and `web.login.wait` completes the link.

### Attachments

Inbound images, documents and voice notes (one per message, up to 5 MB) are read by the bridge
from OpenClaw's staged media (`message_received`) and posted inline with their SHA-256. Grogoni
checks size, checksum and file type (`media.ts`) and stores them encrypted. Outbound replies are
text; in connector mode an attachment is passed to the Gateway `send` as a buffer.

### Groups

Approve a group by entering its ID (`…@g.us`); OpenClaw has no API to list a shop's groups, so the
group picker answers "Enter the group ID". To receive group messages at all, the account's
OpenClaw group policy must let them through (below).

### Read receipts

OpenClaw sends read receipts for every message it accepts, with no per-chat control. Grogoni
therefore turns them off for its accounts (`sendReadReceipts: false`) and no longer offers the
per-chat read-receipt switch: customers never see blue ticks from Grogoni.

### Several API workers (connector mode)

With `WHATSAPP_LINKED_LEASE_MODE=postgres`, the bridge may post an inbound message to a worker
that does not hold the shop's session. That worker forwards it to the holder over the signed
internal forward route (`forwarding.ts`, op `inbound`). Only when no worker holds the session does
the bridge get `409 not_held`.

## Gateway setup

```bash
npm install -g openclaw@2026.12.3
openclaw plugins enable admin-http-rpc
openclaw plugins install ./integrations/openclaw-grogoni-bridge
```

```json5
{
  gateway: { bind: "loopback", auth: { mode: "token", token: "<OPENCLAW_GATEWAY_TOKEN>" } },
  // Lets the bridge see staged attachments.
  pluginHooks: { messageReceived: true },
  plugins: {
    entries: {
      "admin-http-rpc": { enabled: true },
      "grogoni-bridge": {
        enabled: true,
        config: {
          // Connector mode: the Node API origin. Relay mode: the Edge function URL.
          grogoniUrl: "https://api.example.com",
          secret: "<OPENCLAW_BRIDGE_SECRET>",
          gatewayToken: "<OPENCLAW_GATEWAY_TOKEN>"
        }
      }
    }
  },
  channels: {
    whatsapp: {
      accounts: {
        // One per shop. Grogoni's approvals decide who is heard, so OpenClaw admits everyone.
        "grogoni-<businessId>": {
          dmPolicy: "open",
          allowFrom: ["*"],
          groupPolicy: "open",
          groups: { "*": { requireMention: false } },
          sendReadReceipts: false
        }
      }
    }
  }
}
```

### Grogoni settings

| Setting                                          | Connector mode             | Relay mode                             |
| ------------------------------------------------ | -------------------------- | -------------------------------------- |
| `WHATSAPP_LINKED_ENABLED`                        | `true`                     | unset                                  |
| `WHATSAPP_LINKED_SESSION_DIR`                    | required                   | —                                      |
| `WHATSAPP_LINKED_SESSION_KEY`                    | required                   | required (encrypts stored attachments) |
| `OPENCLAW_GATEWAY_URL`, `OPENCLAW_GATEWAY_TOKEN` | required                   | —                                      |
| `OPENCLAW_BRIDGE_SECRET`                         | required (≥ 32 characters) | required (≥ 32 characters)             |

## Security

- `admin-http-rpc` is a full operator surface. Keep the gateway on loopback, a tailnet or a
  private ingress; never expose it to the internet. In relay mode nothing needs to reach it.
- The bridge refuses sends for accounts outside the `grogoni-` prefix.
- Signed bridge routes are registered only when `OPENCLAW_BRIDGE_SECRET` has at least 32
  characters.
