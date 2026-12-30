# Documentation

Start with the [project README](../README.md), then [production readiness](production-readiness.md) for what
works and what is left. If two documents disagree, the code wins, then this page's order.

## Current

**Product**

- [The 3D voice market](frontend/market.md): the home, for shoppers and shopkeepers
- [The conversation and seller canvas](frontend/frontend.md), [My Assistant](frontend/my-assistant.md)
- Selling: [stock sources](commerce/stock-sources.md), [offers](commerce/offers.md),
  [shop pages](commerce/shop-pages.md), [live host](commerce/live-host.md)
- Buying: [chat orders](commerce/buyer-chat-orders.md), [order tracking](commerce/order-tracking.md)
- Money: [payments](commerce/payments.md), [pay links](commerce/pay-links.md),
  [pay later](commerce/credit-requests.md)
- Marketplace: [onboarding](marketplace/onboarding.md), [advertising](marketplace/advertising.md),
  [agent mandates](marketplace/agent-mandates.md)

**Agents and models**

- [Agent jobs, receipts and undo](agents/agent-jobs.md), [standing permissions](agents/delegated-authority.md)
- [Shop ERP tools](agents/shop-erp-tools.md)
- [Business runtime](agent-business-runtime.md), [security](agent-runtime-security.md)
- [Runtime bindings](architecture/native-runtime-bindings.md), [own model key](agents/own-model-key.md)
- [Voice](integrations/voice.md)
- Model Templates: [flywheel](architecture/model-template-flywheel.md),
  [file format](specs/grogoni-model-template-v1.md), [evaluation](architecture/model-template-evaluation.md),
  [lineage](architecture/model-template-lineage.md), [guide for experts](guides/building-a-grogoni-expert.md)

**Channels and deliveries**

- [Messaging gateway](architecture/omnichannel-messaging-gateway.md),
  [WhatsApp](messaging/openclaw-whatsapp.md)
- [Corridor deliveries](architecture/corridor-fulfillment.md)
- [Receipts](receipt-ocr.md), [document reading](../docread.md)

**Running it**

- [Deployment and release order](../deployment.md), [Supabase Edge API](deployment/supabase-edge-api.md)
- [Database operations](database-operations.md), [backups](deployment/neon-supabase-backups.md)
- [Background work](deployment/daemon-lanes.md), [observability](observability.md)
- [Security operations](security-operations.md), [security scanning](security-scanning.md)
- [Resource exhaustion runbook](runbooks/resource-exhaustion.md)

**Identity and Android**

- [Progressive identity](authentication/progressive-identity.md), [passkeys](authentication/pwa-passkeys.md)
- [Live web updates in the app](android/live-web-updates.md),
  [Play submission](android/play-console-submission.md)

## Decisions

[`adr/`](adr) records why, and stays true as history even when a later decision replaces it.

## History

Evidence of a past date. Useful for "why is it like this?", never for "how does it work now?":

- `audits/`, `reviews/`, `testing/`, `benchmarks/`, `implementation/`, `prd/`
- Any file with `audit`, `checklist`, `phase`, `report`, `handoff` or `roadmap` in its name
- `deployment/`: the Render, Railway, DigitalOcean and Vercel inference pages
- `documentation/` at the repository root: the original planning documents
