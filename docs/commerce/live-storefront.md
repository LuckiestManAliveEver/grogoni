# Live storefront chats (Nichukue)

Mockup 3 ("Live voice call") shows the owner listening while the shop's helper answers a customer,
and taking over with **Nichukue**. Customers reach the shop through its storefront link, where
they type or speak (voice typing and Listen); the helper answers each message. This page covers
what the owner sees and can do while that happens.

## What the owner sees

`LiveStorefrontChats.tsx`, at the top of Notifications (where the storefront inbox is). It asks
`GET /businesses/:id/storefront/live` every 4 seconds while that view is open, and shows nothing
when no customer is talking. A chat counts as live while its last message is under 10 minutes old.

Each live chat shows the time since its first recent line, who is speaking, the last six lines
(customer, helper, or you), and:

- **Sikiliza · Listen**: new customer and helper lines are read aloud on this phone, with the
  same voice the chat uses. **Nyamazisha · Mute** stops it.
- **Nichukue · Take over**: the helper stops answering this customer (only this one). A reply box
  appears; replies go through `POST /v1/messages` as before, and the customer sees them from the
  shop.
- **Rudisha · Hand back**: the helper answers again.

## Rules

- `PUT` / `DELETE /businesses/:id/storefront/conversations/:conversationId/takeover` need
  `customer:write` at that shop. The take-over is stored on the conversation's storefront channel
  (`metadata.takenOverBy`, `takenOverAt`); nothing new is persisted.
- While taken over, `attemptPublicAgentReply` returns no reply for that conversation, before any
  model is called.
- **It lapses by itself** 15 minutes after the take-over or the shop's latest reply, whichever is
  later, so a customer is never left with nobody answering. The panel says until when.
- Allowed during recovery probation: it decides who answers one customer and changes no money,
  stock or access.

## Not a phone call

The customer side is the storefront chat, typed or spoken; there is no phone-style call for
customers yet. Owners' own hands-free calls with their helper are `ChatVoiceCall.tsx`.
