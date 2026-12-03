# Latency baseline and instrumentation map (2026-12-01)

No production measurement was taken in this session: there were no production credentials and
no deployment. The numbers below are either **recorded** (dated measurements already in this
repository) or **local** (this session, a container, PostgreSQL 16 on localhost, fake model).
Local numbers show the mechanism works. They are not user-facing latency.

## Recorded production figures

| Metric                       | Value                          | Source                                                                                         |
| ---------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Tap → own bubble             | 20-77 ms                       | [instant-messaging remaining](../audits/instant-messaging-remaining-2026-11-19.md), 2026-11-19 |
| Tap → server acknowledgement | 2.2-3.4 s (server 0.30-0.44 s) | same, one unstable connection                                                                  |
| Inbound message visible      | p50 6.6 s, p90 15.6 s          | same, 2026-11-22                                                                               |
| Edge request, warm           | 300-440 ms                     | same                                                                                           |
| Luna first preview (eval)    | median 953 ms, total 1,063 ms  | `pnpm eval:openrouter-streaming`, 2026-11-21                                                   |

## Local run of the new path (this session)

`tests/turn-stream-relay-postgres.test.ts`, real Edge pipeline, PostgreSQL 16, fake model that
streams half its reply, waits 300 ms, then the rest:

```
agent_turn_completed durationMs=1506 queueWaitMs=402 firstTextMs=456 lockedAttempts=2 liveModelCalls=1
```

`queueWaitMs` runs from the accepting transaction's start, so it includes the POST's own
processing. A row checkpoint was readable from another hub while the model was still answering,
and both the relayed stream and the in-isolate stream ended with `done`.

## Requested marks and where they are measured

| Requested mark                          | Measured by                                                                                         | Gap                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `message.created` → `message.rendered`  | `message.send.accepted_ms` (client beacon)                                                          | -                                      |
| `request.started` → server ack          | `message.send.ack_ms` (client), `message_accepted.serverMs` (server)                                | -                                      |
| `authentication`, `context.loaded`      | `Server-Timing`: `scope`, `locks`, `load`, `hydrate`, `handler`, `persist` in `edge_request_timing` | -                                      |
| `agent.started` (queue wait)            | `agent_turn_completed.queueWaitMs` **(new)**                                                        | -                                      |
| `model.first_token`                     | `agent_turn_completed.firstTextMs` **(new)**, `firstTokenMs` on the model result                    | Only when the running isolate streamed |
| `client.first_token`                    | `agent.turn.first_text_ms` **(new client beacon)**                                                  | -                                      |
| `model.completed`, `response.persisted` | `agent_turn_completed.durationMs`, `lockedAttempts`, `liveModelCalls`                               | -                                      |
| `response.rendered`                     | `agent.turn.reply_ms` (client beacon)                                                               | -                                      |
| `tool.started` / `tool.completed`       | Not separated from the attempt                                                                      | Open                                   |
| Voice: end of turn                      | `voice.end_of_turn_ms` **(new client beacon)**: voice went quiet → recording finished               | -                                      |
| Voice: transcription, first audio       | `voice.transcribe_ms`, `voice.first_audio_ms`, `voice.turn_failed` (client beacons)                 | -                                      |
| Voice: full turn                        | `voice.full_turn_ms` **(new client beacon)**: voice went quiet → reply first heard                  | -                                      |

Percentiles come from the Supabase log explorer over `client_timing` and `agent_turn_completed`
lines. Group by `name` and `network`, and join on `clientMessageId` where present. No line carries
message text, audio, an IP address or an account.

## Voice call turns in production (measured 2026-12-03)

`pnpm measure:voice-turns --from <ISO> --to <ISO>` splits each production call turn into stages
from the Edge logs (read only, needs `SUPABASE_ACCESS_TOKEN` from `.env.local`; durations and
counts only, no ids printed). It writes `report.md` and `report.json` under `--out` (default
`/tmp/voice-turns`). The joining rules are pinned by `tests/voice-turn-latency.test.ts`.

Two My Assistant calls (daemon reply path), 2026-12-02 05:29-05:43 UTC (11 turns) and
2026-12-03 08:42-08:47 UTC (4 turns). "To first audio" runs from the server finishing the
transcription to the first reply audio being synthesized, so the person's own speaking time,
end-of-turn detection and the upload come on top (the phone's `voice.first_audio_ms` beacon:
p50 21.3 s, p90 35.3 s).

| Stage                                     | Median     | Worst seen | Cause                                                                                                       |
| ----------------------------------------- | ---------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| Transcription (server)                    | 0.8-1.4 s  | 11.2 s     | provider                                                                                                    |
| Transcribed -> message accepted           | 2.6-4.0 s  | 13.6 s     | client send, plus 5.7 s waiting for account locks once                                                      |
| Accepted -> daemon task created           | 2.0-2.2 s  | 7.2 s      | a second request after the first                                                                            |
| Task created -> server starts the run     | 6.8-10.9 s | 82.6 s     | the tab claims, then asks the server to run it; a claim answered 546 after commit waited out the 60 s lease |
| Speech synthesis of the first reply audio | 1.9-2.4 s  | 7.7 s      | the whole reply is the first request (156 characters took 7.7 s)                                            |
| **Transcribed -> first reply audio**      | **24 s**   | **82 s+**  |                                                                                                             |

Load signals in the same windows: 153 and 275 `GET /v1/daemon/tasks/:id` reads (the chat result
poller re-reading finished tasks), 546 worker-limit answers on `/v1/daemon/tasks/:id`,
`/v1/daemon/claims` and `/v1/voice/speak`, and 7-8 `CPU Time exceeded`. Every first turn of a call
(2 of 2) stalled for a lease.

## Voice: time to the first spoken word (2026-12-03)

Production on 2026-12-02 logged `voice.spoken ms=7720` for one 156-character reply. The web
client packed sentences into requests of up to 900 characters, so the reply's first speech
request was the whole reply and nothing played until all of it was synthesized. Now the first
request is a short lead (the first sentence, 40 to 120 characters, `splitForSpeech` in
`apps/web/src/messaging/voice-speech.ts`), requested together with the part after it. For that
reply the first request is 66 characters instead of 156, and the reply costs 2 speech requests
instead of 1; no reply costs more than one extra request (checked over 400 generated replies in
`tests/voice-speech.test.ts`).

No production measurement after the change was taken in this session (no deployment). To see
the effect, compare p50 and p95 of `voice.first_audio_ms` and `voice.full_turn_ms`, and the
server's `voice.spoken` `ms` against `textChars`, before and after the deploy. Note that
`voice.first_audio_ms` before 2026-12-03 stopped when the reply was requested, not heard, so it
did not include the speech request at all; use the server's `voice.spoken` lines for the
before figure. `voice.end_of_turn_ms` is mostly the adaptive end-of-turn pause (0.7 to 1.4 s,
`voice-turn-taking.ts`) plus stopping the recorder.

Not changed: in a streamed reply each later block of sentences is requested only when the one
before it has finished playing, so a pause the length of one speech request can fall between
blocks. Prefetching across blocks is the follow-up.
