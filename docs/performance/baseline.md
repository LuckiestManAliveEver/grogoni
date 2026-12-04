# Performance baseline for the distributed edge programme (2026-12-04)

**No new production measurement was taken in this session.** The container's network policy
refuses `grogoni.com` (proxy 403 on CONNECT), Deno is not installed for `pnpm edge:local`, and no
Supabase log access was available. The baseline below is the dated production data already
recorded in this repository. The method to take a fresh one is at the end.

## Recorded production figures (before this programme)

| Measure                                         | p50 / range | Worst / p90    | Source (date)                                          |
| ----------------------------------------------- | ----------- | -------------- | ------------------------------------------------------ |
| Tap -> own bubble                               | 20-77 ms    | -              | instant-messaging-remaining (2026-11-19)               |
| Tap -> server acknowledgement                   | 2.2-3.4 s   | -              | same; server part 0.30-0.44 s; one unstable connection |
| Edge request, warm (server time)                | 300-440 ms  | -              | same                                                   |
| Snapshot `load` stage                           | 165-190 ms  | -              | same (F7)                                              |
| Inbound message visible                         | 6.6 s       | p90 15.6 s     | latency-baseline.md (2026-11-22)                       |
| Luna first streamed text                        | 953 ms      | total 1,063 ms | `pnpm eval:openrouter-streaming` (2026-11-21)          |
| Voice: task created -> server starts the run    | 6.8-10.9 s  | **82.6 s**     | `pnpm measure:voice-turns` (2026-12-02/03)             |
| Voice: transcribed -> first reply audio         | 24 s        | 82 s+          | same                                                   |
| Voice: phone `voice.first_audio_ms`             | 21.3 s      | p90 35.3 s     | same                                                   |
| Redundant `GET /v1/daemon/tasks/:id` per window | 153 and 275 | -              | same                                                   |
| 546 worker-limit answers per window             | 546         | -              | same                                                   |

p95 and p99 were not recorded for most measures. The beacons and log lines needed for them
exist (`client_timing`, `edge_request_timing`, `agent_turn_completed`), and the queries are in
[supabase-edge-api.md](../deployment/supabase-edge-api.md).

## Taking a fresh baseline (reproducible)

1. Public routes, from the vantage point that matters (a phone hotspot in Kenya, or a VM there):

   ```bash
   pnpm bench:edge --base https://grogoni.com/api --runs 50 --label nairobi-<network> --out before.json
   ```

   This reports p50/p95/p99 of headers, total, server (`Server-Timing: edge`) and network time
   per route. It signs in to nothing and writes nothing.

2. Real user flows: percentiles over the existing beacons in the Supabase log explorer
   (`client_timing` names `message.send.ack_ms`, `agent.turn.first_text_ms`, `agent.turn.reply_ms`,
   `voice.first_heard_ms`, `voice.full_turn_ms`), grouped by `network`.
3. Agent dispatch: `pnpm measure:voice-turns --from <ISO> --to <ISO>` for the stage split, and
   count `browser_claim_recovered` (new) beside `browser_claimed`.

A run from a US data centre or with throttled network emulation is not a Kenyan measurement and
must be labelled as what it is.
