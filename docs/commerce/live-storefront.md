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

## The customer's call

On the shop-link page, **Piga simu · Talk to <shop>** (above the message box) starts a hands-free
call: the customer just talks, and the shop answers aloud. It is the same call engine as the
owner's own calls (`conversation-voice.ts`), driven by `useStorefrontCall.ts`:

- Each turn is recorded, its end found by the same speech detector, and transcribed on the guest's
  storefront voice route (`guestVoicePost`), not the signed-in one.
- The words are sent as an ordinary storefront message, so the helper answers exactly as it would
  a typed one (and the page's own quick answers, such as prices, work the same).
- Every new reply on the page is read aloud once: the helper's, and after **Nichukue** the
  shop's own replies (they reach the page within about 5 seconds). What was on the page before
  the call is not read out.
- "Kwaheri" (or "bye") ends it, as on the owner's calls; so does **Kata simu · End call** or
  leaving the page. **Nataka kuongea · Let me speak** cuts a long answer short.
- The button shows once the guest's session exists and the server, browser and connection can
  record and transcribe.

The page tells the server when a call starts, pings every 20 seconds while it lasts, and says
when it ends (`POST /public/storefronts/:agentId/call` with `start`, `ping` or `end`, checked
against the guest's capability). The state sits on the conversation's storefront channel
(`callStartedAt`, `callSeenAt`). A call with no ping for 45 seconds counts as over, so a closed
tab or lost signal clears it. The owner's live panel then says **Live call**, times it from the
start, lists the customer even before they have said anything, and after Nichukue notes that the
owner's replies are read aloud to the customer.

During a take-over the owner replies by typing or by voice: **Ongea · Speak**, talk, then
**Tuma sauti · Send what I said**. The words are transcribed on the owner's signed-in voice route
and sent as the shop's reply through `/v1/messages`, exactly like a typed one; on a call the
customer hears it read aloud in the shop's voice. Starting to speak stops any Listen playback on
the owner's phone, so it never records its own read-aloud.

There is no audio link between the two phones: each side's words travel as messages.
