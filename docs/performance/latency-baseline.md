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
| Voice: transcription, first audio       | `voice.transcribe_ms`, `voice.first_audio_ms`, `voice.turn_failed` (client beacons)                 | End-of-turn detection not beaconed     |

Percentiles come from the Supabase log explorer over `client_timing` and `agent_turn_completed`
lines. Group by `name` and `network`, and join on `clientMessageId` where present. No line carries
message text, audio, an IP address or an account.
