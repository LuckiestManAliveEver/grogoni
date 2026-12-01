# Benchmark results

Each row records where it was run. **Mocked** means a fake model or a fake database;
**local PostgreSQL** means the real Edge pipeline against PostgreSQL 16 in a container;
**production** means grogoni.com. No emulator or physical-device result has been recorded yet.

| Date       | What                                        | Where                 | Result                                                                                                          |
| ---------- | ------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------- |
| 2026-12-01 | Relay protocol and worker hooks (16 cases)  | Mocked                | Pass. Each of 5 deliberate code mutations was caught by at least one case                                       |
| 2026-12-01 | Streamed reply relayed from another isolate | Local PostgreSQL      | Pass. Checkpoint visible mid-turn; both streams end with `done`; preview cleared; another account reads nothing |
| 2026-12-01 | One turn, fake streaming model              | Local PostgreSQL      | `durationMs` 1506, `queueWaitMs` 402, `firstTextMs` 456 (fake model: 300 ms pause mid-reply)                    |
| 2026-11-21 | `pnpm eval:openrouter-streaming` (Luna)     | Production OpenRouter | 5/5, median first preview 953 ms (recorded, not re-run)                                                         |

Production time to first text: **not yet measured.** Measure it after deploying (see the
[deployment runbook](deployment-runbook.md)).
