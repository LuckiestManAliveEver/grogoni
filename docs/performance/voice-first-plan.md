# Voice-first shop actions: a Skydive-style plan

Status: plan, no code changed. First written 2026-12-15, revised the same day to put voice first.

## The problem

Shopkeepers don't have time to type every sale, payment or delivery into a POS or an app. They
are serving a customer, holding goods, counting change. **Speaking is the only input fast enough
to keep up with the counter**, so voice has to be the main way to use Grogoni, not an extra.

Today a spoken request takes **30 seconds to almost 2 minutes** to get a response. That is longer
than the sale itself, so the owner gives up and writes it down later, or doesn't record it at all.

Target: the shop **hears an answer in under a second** and **sees the record within about two
seconds**, in the PWA on an ordinary Android phone, with no app install.

## Why it is slow today

A voice turn is a chain of steps, each waiting for the one before
(`docs/performance/latency-baseline.md`, measured in production 2026-12-02/03):

```text
speak -> end-of-turn pause -> upload audio -> transcribe -> save message -> create task
      -> model with the full prompt (about 73 tools) -> whole reply -> synthesize speech -> play
```

| Stage                                | Median     | Worst seen |
| ------------------------------------ | ---------- | ---------- |
| Transcription (server)               | 0.8-1.4 s  | 11.2 s     |
| Transcribed -> message accepted      | 2.6-4.0 s  | 13.6 s     |
| Accepted -> task created             | 2.0-2.2 s  | 7.2 s      |
| Task created -> run starts           | 6.8-10.9 s | 82.6 s     |
| Speech for the first reply audio     | 1.9-2.4 s  | 7.7 s      |
| **Transcribed -> first reply audio** | **24 s**   | **82 s+**  |

The phone's own beacon: p50 21 s, p90 35 s, before counting speaking time and upload. Changes made
on 2026-12-09 (run inside the request, stream the reply, speak sentence by sentence, save and run
together) cut hops out of this chain but are not yet measured in production. They cannot reach
"instant": the chain is still serial, still waits for speech to finish before understanding it,
and still sends every request, even "sold two sugar", through the big model with every tool.

## How Skydive-type agents feel instant

OpenAI Skydive and its open-source alternative Freefall (github.com/walidboulanouar/freefall, MIT)
both split one slow agent into layers that run at the same time:

1. **A live voice model is always connected.** Audio streams in and out continuously, so it hears
   you while you speak and starts answering the moment you stop. No upload, no separate
   transcription, no separate speech synthesis.
2. **A small, fast model does the doing.** It turns "sold two sugar to Wanjiku" straight into one
   tool call. It does not reason about the whole business.
3. **The big model only plans.** Multi-step or unclear requests are handed to it in the
   background, while the voice keeps talking ("Sawa, let me set that up").
4. **Steps run as they are written.** Each planned step runs the moment it is complete.
5. **Quick yes/no checks go to a decider**, not the planner: _was that for me?_ _is it done?_
   _is it risky?_ (`src/freefall/decide/base.py`).
6. **Safety stays on the fast path:** risky actions need a confirmation, and you can stop or take
   over at any time.

The commentary on Skydive names the trade-off: the fast model is dumber, and an agent that drives
a logged-in computer inherits every session on it. Grogoni avoids both: the fast model only gets
a short list of shop tools that the server checks, and it never drives a browser or holds cookies.

## Target architecture for Grogoni

```text
             PWA (phone)                              Grogoni server
 mic --WebRTC audio--> live voice model <--------- short-lived token, shop scope
                         |   ^ speech back at once
                         | tool call (sale.record, payment.record, stock.check, ...)
                         v
                 Fast action lane --validate--> same tool registry, permissions, approvals
                         |                               |
          local-first write + undo card          sync to server records
                         |
     unclear / multi-step --> Planner (big model), steps streamed one per line
```

| Layer             | Job                                                                                       | Latency target             |
| ----------------- | ----------------------------------------------------------------------------------------- | -------------------------- |
| Live voice model  | Hears, answers aloud, confirms numbers back ("two sugar, 240 shillings, Wanjiku")         | < 1 s to first sound       |
| Fast action lane  | 5-10 everyday tools: sale, payment, stock received, price check, stock check, who owes    | < 2 s to the record        |
| Local-first write | Write to the phone's offline store at once, show an **Undo** card, sync in the background | instant on screen          |
| Planner           | Multi-step and unclear requests; Business Records planner, steps streamed one per line    | seconds, in the background |
| Decider           | "Was that addressed to me?", "is it done?", "is this risky?"                              | < 500 ms                   |

What the PWA needs is already in every modern mobile browser: `getUserMedia` for the microphone
and WebRTC for the audio link. No native app is required, and the existing Android shell gets it
for free. The server only mints a short-lived, shop-scoped session token; provider keys never
reach the phone. Provider choice (OpenAI Realtime, Gemini Live or another) goes through the
existing inference provider registry.

## Safety in a busy shop

- **Customers talk too.** In a shop, most speech near the phone is not for Grogoni. Default to
  hold-to-talk; an always-listening mode needs the "addressed to me?" decider first.
- **Speech is not authority.** Every tool call is validated server-side exactly as a typed one is:
  permissions, tenant scope, approval hashes. The voice model cannot grant itself anything.
- **Money is read back.** Sales and payments are spoken back with the amount; anything
  `CONSEQUENTIAL` (refunds, deletes, sending to a supplier) needs a spoken or tapped "yes".
- **Mistakes are cheap.** Everyday records land with an Undo card, so the owner corrects by voice
  ("no, three sugar") instead of waiting for a confirmation before every sale.

## Plan, in order

Each phase ships alone, keeps the current voice path as a fallback, and keeps every approval,
permission and tenant check. A phase is done only when every box in its checklist is ticked, with
the test, measurement or log line that proves it linked next to the box.

### 1. Measure the real voice delay (small)

Take post-deploy numbers for the 2026-12-09 changes (`voice.first_heard_ms`,
`voice.full_turn_ms`, `pnpm measure:voice-turns`) and add per-tool marks (`tool.started`,
`tool.completed`, approval wait), which are currently an open gap. This is the baseline every
later phase is judged against, and it shows how much of the 30 s-2 min is still left.

Checklist:

- [ ] The 2026-12-09 voice changes are deployed and p50 / p90 / worst of `voice.first_heard_ms`
      and `voice.full_turn_ms` are recorded for at least one week of real calls.
- [ ] Every tool call logs `tool.started`, `tool.completed` and approval wait time, with no message
      text, audio or account ids in the line.
- [ ] `pnpm measure:voice-turns` reports these new marks next to the existing stages.
- [ ] A test asserts the marks are written for one `sale.record` and one read-only tool.
- [ ] The baseline table in `docs/performance/latency-baseline.md` is updated with the new numbers
      and the date, so later phases have a fixed "before".

### 2. Live voice session in the PWA, talk only (medium)

A server route that mints a short-lived token for the current shop, and a PWA client that opens a
WebRTC audio session to the live voice model with the shop's instructions, language (English,
Kiswahili, Sheng) and personality. No tools yet: it answers questions it can answer from the
prompt and says "I'll note that" for the rest, which goes through today's path.

Checklist:

- [ ] A signed-in owner can open a live voice session from the PWA in Chrome on Android, with
      hold-to-talk, and from the Android shell, with no app install or update.
- [ ] The server mints a short-lived token scoped to one account and one shop; provider keys never
      reach the phone, and an expired or other-shop token is refused (tested).
- [ ] The session carries the shop's own instructions, personality and language, and answers in
      English, Kiswahili or Sheng as the owner speaks.
- [ ] First spoken answer in under 1 s at p50 and under 2 s at p90, measured on a mid-range Android
      phone over mobile data, logged as a new `voice.live.first_audio_ms` beacon.
- [ ] Releasing the button stops the microphone and the paid audio stream within 1 s.
- [ ] Requests it cannot answer are handed to today's voice path and still produce a saved reply.
- [ ] When WebRTC is unavailable or the network is too weak, the PWA falls back to today's voice
      notes automatically, and says so in one line.
- [ ] The whole feature is behind a per-shop flag, off by default.

### 3. Fast action lane (medium, the main win)

Give the live session the 5-10 tools that cover most counter interactions. Each call goes through
the existing tool validation, writes to the offline runtime at once (`packages/offline-runtime`),
shows an Undo card, speaks the result back, and syncs. Money is always read back.

Checklist:

- [ ] The live session can call only the listed everyday tools: record a sale, record a payment,
      stock received, price check, stock check, who owes. Any other tool name is refused.
- [ ] Every call passes the same server-side validation, permission, tenant and approval checks as
      a typed request; a test proves a voice call cannot do what the same typed call cannot.
- [ ] "Sold two sugar to Wanjiku" is heard, read back with the amount and visible as a sale on the
      phone within 2 s at p50, measured with phase 1's marks.
- [ ] Every money record is spoken back with item, quantity, amount and customer.
- [ ] Each record shows an Undo card; "undo" or "no, three sugar" by voice corrects it, and the
      correction is a normal audited change, not a silent overwrite.
- [ ] Records are written to the offline store at once and sync to the server; a sale made with no
      signal appears on the server once the phone is back online (tested).
- [ ] An eval set of at least 200 real owner phrases (English, Kiswahili, Sheng; names, prices,
      quantities) shows the fast lane picks the same tool and inputs as the full agent, with the
      agreement rate recorded and any money mismatch treated as a failure.
- [ ] When the fast lane is unsure, it asks one short question or hands the request on; it never
      guesses a price, quantity or customer.
- [ ] Cost per recorded sale is measured and written into this document.

### 4. Hand hard requests to the planner (medium)

A `task` tool on the live session hands multi-step or unclear requests to the big model in the
background, while the voice says it is working on it. The Business Records planner changes from
one JSON object to one step per line, so each step appears, and can be approved, as it is written.
Read-only steps run at once; others wait for approval as today.

Checklist:

- [ ] A multi-step request ("add three new products and invoice Mama Njeri for them") is handed to
      the planner, and the voice acknowledges it within 1 s instead of going silent.
- [ ] The planner writes one step per line, and the first step appears on screen before the plan
      is finished (tested with a slowed fake model).
- [ ] Each step is checked with the existing reference rules as it arrives; a bad step stops the
      plan without running anything after it.
- [ ] Read-only steps run at once; steps that change records still need the owner's approval, and
      the owner can approve step 1 while later steps are still being written.
- [ ] The voice tells the owner when the planned task is done or needs them.
- [ ] Existing Business Records planner tests still pass.

### 5. Decider and always-on listening (medium)

Add a typed decider (yes/no, choice, score; hard timeout; safe fallback) for "addressed to me?",
"done?" and "risky?". With it, offer an always-listening mode for owners who want hands-free use.

Checklist:

- [ ] A decider interface in `packages/tool-core` answers yes/no, choice and score questions with a
      hard timeout; on timeout or error it falls back to the safe choice (ask, or full path).
- [ ] The decider can only choose a cheaper path or ask a question; a test shows it cannot approve,
      authorize or skip a check.
- [ ] "Was that addressed to me?" is right on a recorded set of shop audio with customers talking,
      and a false "yes" never records money without the read-back.
- [ ] Always-listening is a separate opt-in setting, shows a visible "listening" state at all times,
      and can be turned off with one tap or by voice.
- [ ] Decider answers come back in under 500 ms at p50.

### 6. Weak or no network (later)

When there is no data, fall back to on-device speech recognition plus the deterministic parser for
the top intents, written to the offline store and synced later. See `docs/on-device-ai-models.md`.

Checklist:

- [ ] With the phone in airplane mode, a spoken sale, payment or stock-received note is understood
      on the device and saved to the offline store.
- [ ] Anything the on-device parser cannot understand is saved as a voice note to handle later,
      never dropped.
- [ ] Offline records sync once the network returns, with the existing conflict rules.
- [ ] The owner can see which records were made offline and are waiting to sync.

### Later: the computer runtime

The first version of this plan led with the browser computer runtime: send only what changed
after each action instead of 40,000 characters of page text, skip unchanged screen frames, and
run several low-risk commands per call. Still worth doing, but it does not help the shopkeeper at
the counter, so it comes after voice.

Checklist (when picked up):

- [ ] After an action, the runtime returns what changed instead of the full page text; full
      observation is still available on request.
- [ ] Live-view frames that did not change are not sent again.
- [ ] Several low-risk commands can run in one call, stopping at the first that needs approval.
- [ ] Observation size and actions per minute are measured before and after on a fixture page.

## Costs and risks

- **Price.** Live audio models cost more per minute than text. Hold-to-talk keeps the meter off
  between requests; measure the cost per recorded sale in phase 3.
- **Data.** WebRTC audio is small (Opus, tens of kbit/s), but a weak connection still adds delay;
  phase 2 needs a tested fallback, not just a happy path.
- **Accuracy.** A fast model will mishear some names and numbers. Reading back, Undo and the eval
  set in phase 3 are the guard, not a bigger model.
- **Not adopting:** driving the owner's own logged-in computer, as Skydive and Freefall do.

## Recommendation

Do phase 1 now, then build phases 2 and 3 together as one feature behind a flag, for one test
shop. That is the change that takes a sale from "30 s to 2 min" to "said it, heard it, done".
