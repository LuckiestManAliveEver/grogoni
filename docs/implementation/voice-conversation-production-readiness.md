# Voice conversation: production readiness

Tracks the eight-phase voice overhaul started on 2026-12-01 after the production report: a call
with the Shopkeeper agent answered every utterance with "Didn't catch that. Listening again.",
errors were never spoken, and a text reply arrived 12 minutes after its message.

Statuses: Not started · In progress · Implemented · Tested · Deployed · Production verified ·
Blocked. **Tested** means automated tests in this repository pass. It never means the change is
live. Nothing below is **Deployed** or **Production verified** yet (see Blockers).

## Root cause of the 2026-12-01 call failure

**Every real Chrome recording was refused by the server before transcription.**

1. Chrome's `MediaRecorder` writes the WebM Segment and every Cluster with an "unknown size",
   encoded as the 8-byte EBML integer `0x01 FF FF FF FF FF FF FF`.
2. `vint()` in `services/api/src/cp2/voice/audio-duration.ts` decoded that to 2^56 − 1, which is
   above `Number.MAX_SAFE_INTEGER`, and returned `null` _before_ checking the unknown-size flag.
   The whole file then read as "duration unmeasurable".
3. The transcription route refuses an unmeasurable recording with
   `400 voice_audio_invalid` whenever a usage store is configured
   (`voice-routes.ts`). On the Supabase Edge API, the production topology, the usage store is
   created whenever the database pool exists, with or without daily limits
   (`edge-domain-routes.ts`). So it was effectively always on.
4. The web client (production build before `0de2c00`) mapped every non-stop transcription error
   to "Didn't catch that. Listening again."; three in a row ended the call. The agent never
   received a word.

The unit-test fixture used the 1-byte unknown-size form (`0xFF`), so tests passed. The voice
eval calls the transcriber directly, not the route with usage, so it passed too.

**Reproduction (in this repository, no credentials).** Headless Chromium 1.x recorded a tone
through `MediaRecorder` (`audio/webm;codecs=opus`, `start(1000)`, exactly as the app does). The
old parser returned `null` for 0.2 s, 0.6 s and 3 s recordings, and for Chromium's
`audio/mp4`. The new route test `2026-12-01 call failure: real browser recordings with the usage
store on` fails with `400` on the old parser and passes on the new one.

**Same defect, wider blast radius.** Voice typing in the composer and transcription of voice
notes sent to agents go through the same parser, so they were broken the same way wherever the
usage store was on. Fragmented MP4 (Chrome and Safari `audio/mp4`) was also rejected outright.

**Still unconfirmed against production logs.** Expected evidence: Supabase function logs with
`{"event":"voice.transcribe_failed","code":"voice_audio_invalid"}` for each failed call turn
since migration 144 / commit `e6cf299` (2026-11-28). Query the `api` function's logs for
`voice.transcribe_failed` and group by `code`. This needs Supabase dashboard access, which this
session does not have.

## 12-minute reply delay

The delayed reply showed a daemon execution status ("Background task: completed"), so it ran
through the daemon task queue, not an interactive path. In assistant-scope chats,
`useChatRuntimeState.ts` calls `submitChatDaemonTask`. The browser lane in the open, visible tab
is meant to claim the task at once. If no tab claims it (tab hidden or backgrounded, Web Lock
held by another tab, lane stalled, claim failed), the **server lane takes a user's task only
after `DAEMON_USER_TAKEOVER_MS` (default 10 minutes)**, at the next minute-granularity cron
wake. 10 minutes of takeover plus the cron tick plus execution matches the observed 12 minutes.

- Verify with `select id, created_at, updated_at, payload->>'lane', attempts, error_code from
grogoni_daemon_tasks where idempotency_key = 'chat:<clientMessageId>'`. A `server` lane with
  about 10 minutes between `created_at` and the run confirms it.
- **Fixed (not yet deployed):** chat replies (conversation tasks of kind `reply`, not recurring)
  are now created `server_immediate` (`edge-lane.ts` `createTask`). The open tab is still woken
  and normally claims first. If none does, the server takes the reply at the next minute's
  wake. Worst case is about a minute plus the model call, instead of 10+ minutes. Reminders and
  other background tasks keep the takeover delay.
- **Second defect fixed with it:** `lowerHintFor` added the takeover delay to every user task,
  `server_immediate` included, so the cron wake could sleep 10 minutes even for the WhatsApp
  worker's immediate tasks. It now uses the same rule as the claim SQL.
- **Cost:** the server runs a chat reply whenever no tab claims it within a minute. Previously
  that happened only after 10 minutes. `DAEMON_CHAT_REPLY_SERVER_IMMEDIATE=false` reverts the
  behaviour without a deploy (for tasks created afterwards).
- Tests (real PostgreSQL 16): `edge-lane.test.ts`: "a chat reply no tab claims is answered by
  the server at its next wake" (fails on the old code), "the open tab still claims an
  immediate chat reply first, and only one lane runs it", and the flag-off case.

## Checklist

| Phase | Task                                                                                          | Root cause / reason                                                            | Affected files                                                                        | Status      | Test evidence                                                                                                                  | Production verification                                             | Deployment id | Commit      | Known limitations                                                                                                            | Rollback                                                  |
| ----- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1     | WebM 8-byte unknown size                                                                      | `vint` overflow check before unknown flag                                      | `services/api/src/cp2/voice/audio-duration.ts`                                        | Tested      | `audio-duration.test.ts` "real MediaRecorder recordings"; `voice-routes.test.ts` "2026-12-01 call failure" (fails on old code) | Not verified: needs `voice.transcribed` lines for webm after deploy | none          | d38cd91     | none known                                                                                                                   | revert commit; behaviour returns to refusing Chrome audio |
| 1     | Fragmented MP4 duration                                                                       | `moof` rejected outright                                                       | same                                                                                  | Tested      | fixtures `chromium-mediarecorder-2s.mp4`, `fragmented-aac-1500ms.m4a`                                                          | Not verified (no Safari device here)                                | none          | d38cd91     | Safari fixture is ffmpeg-made in Safari's layout, not recorded on Safari                                                     | revert                                                    |
| 1     | Server trace: turn id, stage, seconds, format, language                                       | failures were one opaque code                                                  | `voice-routes.ts`                                                                     | Tested      | trace test in `voice-routes.test.ts`                                                                                           | Not verified                                                        | none          | d38cd91     | Edge cannot see client disconnects (unchanged)                                                                               | revert                                                    |
| 1     | Client failure categories (23)                                                                | everything collapsed into "Didn't catch that"                                  | `apps/web/src/messaging/voice-failure.ts`, `voice-speech.ts`, `conversation-voice.ts` | Tested      | `tests/voice-call-feedback.test.ts`                                                                                            | Not verified                                                        | none          | d38cd91     | agent runtime failures surface only as `agent_timeout` (no server signal yet)                                                | revert                                                    |
| 1     | Client timings: `voice.transcribe_ms`, `voice.first_audio_ms`, `voice.turn_failed` + category | no field metrics                                                               | `client-timings.ts` (web and Edge)                                                    | Tested      | `tests/client-timings.test.ts` "voice turn measures"                                                                           | Not verified                                                        | none          | d38cd91     | p50/p95 need log queries after deploy                                                                                        | revert; the Edge route drops unknown names                |
| 1     | Production config verification (keys, models, voices, migrations)                             | —                                                                              | —                                                                                     | Blocked     | —                                                                                                                              | —                                                                   | —             | —           | No Supabase/OpenRouter access in this session                                                                                | —                                                         |
| 2     | Same recording retried once on network/provider failure                                       | person had to repeat                                                           | `conversation-voice.ts`                                                               | Tested      | "sends the same recording once more"                                                                                           | Not verified                                                        | none          | d38cd91     | at most one retry; no retry for rate limits                                                                                  | revert                                                    |
| 2     | No forced English: hint only for Kiswahili                                                    | default `en` was always sent                                                   | `voice-language.ts`, `conversation-voice.ts`                                          | Tested      | "does not force English transcription"                                                                                         | Not verified                                                        | none          | d38cd91     | composer dictation still sends the chosen language; no vocabulary hints (OpenRouter transcription prompt support unverified) | revert                                                    |
| 2     | Tiny recordings not uploaded                                                                  | wasted calls                                                                   | `conversation-voice.ts`                                                               | Tested      | hook tests                                                                                                                     | —                                                                   | none          | d38cd91     | —                                                                                                                            | revert                                                    |
| 2     | "No speech" never ends a call                                                                 | three silences hung up                                                         | `conversation-voice.ts`                                                               | Tested      | "hearing nothing never ends the call"                                                                                          | —                                                                   | none          | d38cd91     | —                                                                                                                            | revert                                                    |
| 2     | Adaptive VAD, pre-roll, noise floor, human-speech WER                                         | —                                                                              | `voice-activity.ts`, `silero-activity.ts`                                             | Not started | —                                                                                                                              | —                                                                   | —             | —           | Recording starts before VAD, so onset is not clipped today; endpointing stays 0.8 s (Silero) / 0.9 s (loudness)              | —                                                         |
| 3     | Deterministic spoken feedback, en + sw, mic closed while speaking                             | errors were silent                                                             | `voice-feedback.ts`, `conversation-voice.ts`, `voice-speech.ts` (`say`, `hush`)       | Tested      | `voice-call-feedback.test.ts`                                                                                                  | Not verified on devices                                             | none          | d38cd91     | Kiswahili wording needs native-speaker review; no bundled audio prompts (device voice, then server voice)                    | revert                                                    |
| 3     | TTS fallback on any provider error, and on playback error                                     | only `voice_unavailable` fell back                                             | `voice-speech.ts` `speakReply`                                                        | Tested      | `voice-speech.test.ts` "falls back to browser speech on a provider error"                                                      | Not verified                                                        | none          | d38cd91     | —                                                                                                                            | revert                                                    |
| 3     | Visual notice when no voice can play a reply                                                  | silent failure                                                                 | `conversation-voice.ts`, `streamed-speech.ts`                                         | Tested      | "a reply no voice could play"                                                                                                  | —                                                                   | none          | d38cd91     | —                                                                                                                            | revert                                                    |
| 4     | Explicit interaction modality on turns                                                        | modality inferred nowhere; calls send ordinary text                            | messaging send path, server message content                                           | Not started | —                                                                                                                              | —                                                                   | —             | —           | Voice already uses the same agent, tools and confirmations as text (utterances are sent as typed messages)                   | —                                                         |
| 5     | Slow-progress prompts (8 s)                                                                   | silence while waiting                                                          | `conversation-voice.ts`                                                               | Tested      | unit tests                                                                                                                     | —                                                                   | none          | d38cd91     | —                                                                                                                            | revert                                                    |
| 5     | 12-minute delay: chat replies `server_immediate`; wake hint honours it                        | 10-minute takeover for unclaimed chat replies; hint ignored `server_immediate` | `services/api/src/daemon/edge-lane.ts`                                                | Tested      | `edge-lane.test.ts` (3 new tests, real PostgreSQL)                                                                             | Not verified: needs the task-row query above after deploy           | none          | see git log | at most about 1 minute plus the model call when no tab claims; more server inference                                         | `DAEMON_CHAT_REPLY_SERVER_IMMEDIATE=false`, or revert     |
| 6     | Natural conversation, barge-in improvements, streaming STT/TTS                                | —                                                                              | —                                                                                     | Not started | —                                                                                                                              | —                                                                   | —             | —           | the call is turn-based (half-duplex with loudness barge-in), not full duplex                                                 | —                                                         |
| 7     | Hide "Background task: completed" and raw error codes                                         | internal noise in chats                                                        | `ConversationExecutionControls.tsx`                                                   | Tested      | full suite                                                                                                                     | —                                                                   | none          | d38cd91     | waiting/failed tasks still show, in plain words; the code is in the tooltip                                                  | revert                                                    |
| 7     | Low-end device profiling, data-saver path audit                                               | —                                                                              | —                                                                                     | Not started | —                                                                                                                              | —                                                                   | —             | —           | Silero is already skipped on data saver                                                                                      | —                                                         |
| 8     | Human speech evaluation, device matrix, failure injection, staged rollout                     | —                                                                              | —                                                                                     | Blocked     | —                                                                                                                              | —                                                                   | —             | —           | needs consented recordings, physical devices and production access                                                           | —                                                         |

## Blockers

- **Deployment.** Production is Vercel (web) plus the Supabase Edge function `api`. This session
  can push the development branch only; merging and `supabase functions deploy api` need the
  maintainer.
- **Production logs and configuration.** No Supabase, Neon or OpenRouter access here, so the
  `voice_audio_invalid` evidence, the daemon task timings, and the configured models and voices
  are unverified.
- **Devices and human speech.** All evidence is from headless Chromium recording a tone. No
  Android phone, Samsung Internet, iOS Safari, or real Kenyan English / Kiswahili speech has
  been tested.

## Rollback

Each change is client- or route-local and needs no migration. Reverting the commit restores
the previous behaviour. Deploy the web app and the `api` Edge function from the same commit:
the server change (the parser) is what fixes calls, and the client changes are safe against
either server version.
