# Faster actions: what to take from Freefall

Status: plan, no code changed. Written 2026-12-15.

Freefall (github.com/walidboulanouar/freefall, MIT, Python + Swift, macOS) is an open-source
voice and screen agent built to act fast. This plan compares how it gets its speed with how
Grogoni runs actions today, and proposes what to adopt, in order. It ports ideas, not code: Freefall
is a Python desktop agent, Grogoni is TypeScript on the Edge API with a Playwright worker.

## How Freefall is fast

1. **Big model plans, small model judges.** The planner writes one command per line
   (`click`, `type`, `press`, `scroll`, ...). Short bounded questions go to a fast "decider"
   instead of the planner: _is this speech for me_, _is the step done_, _is this action risky_,
   _is the plan stale_ (`src/freefall/decide/base.py`). Each is a predicate, choice or score,
   capped at 8 s, and the loop keeps working if the decider fails.
2. **Commands run while the model is still writing.** Each line is parsed and queued the moment
   its newline arrives; one dispatcher runs safety gate -> executor in order
   (`src/freefall/brain/loop.py`). The first click can happen before the reply is finished.
3. **Early done.** After a turn that acted, the decider checks "is the whole task done?" while the
   next planner turn starts; above 0.8 the task ends and that turn's commands never run.
4. **Only changed frames.** A 96x60 grey thumbnail diff decides whether a frame is worth sending;
   a 2 s heartbeat keeps the view from going stale (`src/freefall/capture/gate.py`).
5. **Six clocks per action.** Observation, transport, inference, dispatch, app response, feedback,
   logged per command (`src/freefall/clock.py`), so every slow step has a name.
6. **Same safety on the fast path.** Dry run by default, confirmation countdown for sends and
   deletes, Esc twice stops everything, user input pauses the agent.

## How Grogoni runs actions today

| Area                    | Today                                                                                                                                                                       | Where                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Computer runtime        | One tool call per action. Every `act` returns a full `observe`: up to 40,000 characters of page text. Click/fill wait up to 10 s. Frames are full JPEGs fetched by polling. | `services/computer-runtime/src/playwright-runtime.ts`                    |
| Multi-step owner tasks  | Business Records planner returns the **whole** JSON plan (up to 20 steps), then the owner approves each step.                                                               | `services/api/src/cp2/domains/agent-runtime/business-records-planner.ts` |
| Skipping the big prompt | Only for small talk (greetings, thanks). Any request takes the full path with ~73 tools.                                                                                    | `docs/performance/fast-path.md`                                          |
| Timing                  | Turn-level marks exist (`queueWaitMs`, `firstTextMs`, `durationMs`). `tool.started` / `tool.completed` are **not separated**.                                               | `docs/performance/latency-baseline.md`                                   |
| Recorded speed          | Luna first preview median 953 ms. Voice call: transcribed -> first reply audio median 24 s, mostly queueing and leases, not the model.                                      | same                                                                     |

So Grogoni already has the safety half (approval hashes, `READ` / `MUTATE` / `CONSEQUENTIAL`,
takeover, fresh observation on release) and a planner. What it lacks is Freefall's pipelining:
it waits for whole plans and whole observations, and cannot yet say where an action's time goes.

## Plan, in order

Each phase is useful alone and keeps every existing approval, permission and tenant check.

### 1. Measure each action (small)

Add Freefall-style per-action marks to the tool path: `tool.started`, `tool.completed`,
`observe_ms`, `approval_wait_ms`, `model_ms` for the call that proposed it. Log them next to
`agent_turn_completed`. This closes the open `tool.started / tool.completed` gap and tells us
which of the phases below matters most before building them.

Done when: a test asserts the marks for one computer action and one `sale.record`.

### 2. Lighter observations (small)

- After an action, return what **changed** (URL, title, a text diff or the focused region) instead
  of the full 40,000-character body; full `observe` stays available on request.
- Gate live-view frames with a thumbnail diff plus heartbeat, so the chat card stops downloading
  identical JPEGs.
- Wait for the page to settle (navigation or a short network-idle window) instead of relying on
  the 10 s action timeout.

Done when: a fixture page shows smaller observation payloads and fewer frames for the same task.

### 3. Run plan steps as they stream (medium)

Change the Business Records planner from one JSON object to **one step per line** (JSONL). Parse
each line as it arrives, validate it with the existing reference rules, and show it to the owner
right away. Steps that are `READ` run immediately; `MUTATE` and `CONSEQUENTIAL` steps still wait
for the owner's approval, but the owner can approve step 1 while step 2 is still being written.

Apply the same shape to the computer runtime later: a `computer.run` tool that takes several
command lines, runs low-risk ones as they parse, and stops at the first one that needs approval.

Done when: the first step appears before the plan finishes, with the existing planner tests passing.

### 4. A fast decision lane (medium)

Add a typed decider interface in `packages/tool-core` (predicate / choice / score, hard timeout,
safe fallback to the full path) for bounded questions:

- **Simple single-action requests.** "Sold 2 sugar to Wanjiku" is one `sale.record`. Let the
  deterministic parser or a small model fill it and skip the 73-tool prompt, as the small-talk
  fast path does today. Low confidence -> full path.
- **Step done?** After a computer action, ask the small model, not the planner.
- **Early done.** Ask "is the whole task done?" in parallel with the next planner call.

The decider never authorizes anything: it can only choose a cheaper path, and every proposal is
still validated server-side.

Done when: an eval set of owner requests shows the fast lane's choices match the full path, and
the fast lane is measured faster with phase 1's marks.

### 5. Voice: act on the partial transcript (later)

Freefall starts once the request is complete in the partial transcript. Grogoni's voice delay is
mostly queueing and leases (24 s median), so fix those first; partial-transcript starts come after.

## Not adopting

- **Driving the user's own desktop.** Freefall controls a logged-in Mac, so the agent inherits
  every cookie on it. Grogoni's isolated browser contexts with encrypted per-profile storage are the
  safer design; keep them.
- **Raw coordinate clicks as the default.** Keep locators and accessibility targets first, as
  Freefall's own Live mode does.

## Recommendation

Do phase 1 and 2 first: both are small and phase 1 tells us whether phase 3 or 4 saves more.
Then phase 4's single-action lane, because owners' everyday requests (sell, restock, record a
payment) are the most frequent and currently pay for the full prompt.
