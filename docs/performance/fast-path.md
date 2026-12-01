# Conversational fast path

Phase 4 of the [low-latency programme](implementation-checklist.md).
Code: `services/api/src/cp2/domains/agent-runtime/fast-path.ts`, applied in the runtime turn in
`agent-runtime/store.ts`. Tests: `tests/agent-fast-path.test.ts`.

## What it skips

An agent turn normally offers the model every tool the shop enabled, with their output rules and
worked examples, plus business records retrieved for the message. A greeting or a thank-you
needs neither. On the fast path the model is offered **no tools and no retrieved records**.

It keeps the shop's own instructions and personality, its owner corrections, the conversation
history and the language rule, so the reply still sounds like this shop.

Measured on 2026-12-01 with the default tool set (73 tools): the model instructions are
**3,050 characters on the fast path against 10,298** on the full path. That is about 7,200
characters, or roughly 1,800 tokens, less to send and prefill on every small-talk turn, before
counting any retrieved records. The test keeps the fast prompt under half the full one.

Not skipped: the turn still goes through the durable queue and the locked save of its reply, so
small talk is saved, ordered, cancellable and recoverable like any other reply.

## When it applies

All of these must hold. Otherwise the turn takes the full path.

- The deterministic parser found no intent (`unknown`), and no command, hashtag, import,
  messaging, network, commerce or context-script proposal claimed the message.
- The **whole** message is small talk: greetings, "how are you", thanks and farewells in English,
  Kiswahili and Sheng (up to three chained, each optionally followed by "there", "boss", "rafiki"
  and similar). "Hi, do you have sugar?" is a request, not small talk.
- No digits: those are quantities, prices or phone numbers.
- It contains none of the words that can answer a pending confirmation ("yes", "no", "ok",
  "sawa", "ndio", "confirm", "cancel"). These are never in the small-talk list.
- Not a voice-evidence turn, not a confirmation, no channel evidence, no portable skill or
  catalogue, and no production model template for the shop (a tuned shop keeps its template).

No model is asked to classify, so routing adds no inference call.

## Safety

The fast path only removes capabilities. The model cannot propose a tool it was not offered, and
every proposal is still validated server-side, so classification cannot bypass a permission,
an approval or tenant isolation. If a small-talk turn gets something wrong, the next message
takes the full path; nothing is cached between turns.

## Observability

The turn's `intent.routed` telemetry carries `executionPath` (`fast` or `full`) and
`fastPathKind` (`greeting`, `wellbeing`, `thanks`, `farewell`, or null). `model.prompt_built`
already records `allowedToolCount`.
