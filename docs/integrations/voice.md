# Voice: talking with agents

People can talk to an agent and listen to its replies. Speech-to-text (voice typing) and
text-to-speech (Listen) both run on the server through OpenRouter's audio endpoints, using
the same `OPENROUTER_API_KEY` as chat. The browser's own speech is the fallback.

| Direction    | Endpoint                    | OpenRouter                     | Default model                               |
| ------------ | --------------------------- | ------------------------------ | ------------------------------------------- |
| Voice typing | `POST /v1/voice/transcribe` | `/api/v1/audio/transcriptions` | `openai/gpt-4o-transcribe`                  |
| Listen       | `POST /v1/voice/speak`      | `/api/v1/audio/speech` (MP3)   | `elevenlabs/eleven-v4-turbo`, voice `sarah` |

Code: `services/api/src/cp2/voice/` (server), `apps/web/src/messaging/voice-speech.ts`,
`apps/web/src/hooks/useVoiceInput.ts`, `apps/web/src/hooks/useReadAloud.ts` (web).

## What the person sees

- **Voice typing.** Tap the microphone in the composer and speak, then tap again (it stops by
  itself at 60 s). The text is added to the draft. It is never sent without the person: they
  review it and press Send. Status line: "Listening…", then "Turning your words into text…".
  If the transcription fails (provider down, offline), the recording is kept and a **Try again**
  button sends the same audio again; nothing has to be said twice. Taps while the microphone
  is opening or while the text is coming back are ignored, and leaving the chat releases the
  microphone and cancels any upload.
- **Language.** Choose English or Kiswahili beside the microphone. The choice is remembered on
  the device and sent with transcription and speech requests; browser speech uses it too.
- **Voice call.** In a signed-in agent conversation (not a help topic), tap the call icon in the
  chat's title row, beside the agent's name. Agent chats have no thread header, so this slim row
  (the agent's name and the icon) is pinned at the top of the thread: the call is one tap away
  however far the chat is scrolled. During a call the icon turns red and ends the call; a double tap
  counts once. When a call cannot start (text, an attachment or a reply is pending in the composer)
  the icon is disabled and says why.
  The chat turns into the call: the composer is replaced by the call panel (the agent's name, the
  call state, a timer, what was last heard, **Interrupt** while the agent speaks, and **End
  call**), and the thread above stays as the live text transcript. A pause after speech ends the
  recording and sends its transcript as a text message marked as spoken
  (`content.interaction: { modality: "voice_live", voiceSessionId: <call id> }`, shown as
  "Spoken in a call"). The agent acts on it like a typed message, with the same agent, model,
  history, tools and permission checks, and any confirmation card appears in the thread to tap.
  One difference: because a transcript can mishear an amount or a name ("1,500" as "15,000"), any
  tool that is not read-only needs that confirmation tap even where a typed request would run at
  once (for example `product.create` with starting stock). The model is also told the words were
  transcribed and will be heard: brief plain sentences, and repeat back amounts, quantities and
  names before any change. The marker is set by the call, never inferred from text; it can only add
  restrictions, so a client that leaves it out gets typed behaviour. `/skill` commands are not
  taken from a call. The reply is spoken and the microphone reopens, until the person
  hangs up. When one turn ends with several agent messages (a card, then the answer), each is
  spoken in order. Stand-ins are never spoken: the server turn's "Working on a reply…" and the
  on-device model's "…" before its first words; an on-device reply is spoken sentence by sentence
  as it is written. A reply that arrives late (after the no-reply notice) is still spoken, unless
  the person has already started talking. Messages already in the chat when the call starts are
  not read out. Each reply is spoken once, even when its local copy is later replaced by the
  server's (they share a client message id).
  - If sending an utterance fails, its words go back to the message box (for after the call), the
    status says "Couldn't send that. It is in the message box. Listening again." and the call
    continues. A message box with text in it stops a call from starting, never one in progress. Speak or tap **Interrupt** during a reply to stop playback and start the next
    turn.
    Completed sentences of a streaming reply are spoken while the agent is still writing. In My
    Assistant a call's reply is run inside the request that queues it and streamed back on it
    (`runNow`, `POST /v1/daemon/tasks` with `accept: text/event-stream`), instead of waiting for a
    tab to claim the task, and it starts together with saving the spoken message rather than after
    it; see docs/performance/latency-baseline.md.
  - The call is persistent, and it **says** what went wrong, so nobody has to look at the screen
    (`apps/web/src/messaging/voice-failure.ts`, `voice-feedback.ts`). Every failed turn gets a
    category (microphone denied or missing, empty recording, unsupported or unmeasurable audio,
    no speech, offline, network, signed out, voice service misconfigured, rate limited, quota,
    provider timeout or failure, usage store, agent timeout, send failed, speech failed). A
    failure in transit or at the provider sends **the same recording once more** before saying
    anything (nothing was transcribed or billed, so the person need not repeat). Then the call
    says a fixed sentence in the chosen language ("I didn't catch that. Could you repeat
    yourself?", "I've lost the connection. Let me try again.", "I'm having trouble with the voice
    service.", "Your voice allowance has been reached. You can continue by typing.", "I can't
    access your microphone. Please check your permissions.", and the Kiswahili equivalents) and
    shows it. Prompts are spoken by the device's own voice first (instant, free, works offline),
    by server speech only where the device has none, and never by the model; prompts about the
    connection or the voice service use the device voice only. The microphone stays closed while
    a prompt is spoken, so the call can never hear its own prompt as a turn, and prompts never
    reach the agent. Hearing nothing never ends the call; three other failures in a row do. A
    failure retrying cannot fix (voice off, signed out, quota) is said, then ends the call with
    the reason on screen. **Losing the connection does not end the call**: it says "I've lost the
    connection", lets the microphone go, keeps the unsent recording, and shows "Connection lost ·
    reconnecting…". When the device is back online it says "We're connected again" and sends that
    same recording, so nothing has to be repeated. After two minutes offline the call ends with
    the reason. After 8 s transcribing the call says "I'm still processing
    what you said."; after 8 s waiting for the agent, "I'm still working on that." (a reply that
    starts meanwhile cuts the prompt off). If no reply text arrives within 120 s of sending, it
    says "No reply arrived. I'm listening again." and the microphone reopens.
  - The call ends when the person hangs up, the chat changes, or calls stop being possible in the
    chat (for example, the session ends). When the page is hidden the call pauses and lets the
    microphone go (browsers stop background microphones, and the call never records in the
    background); it resumes when the page is visible again. It is never on by default.
  - **States.** Connecting, Listening, "Hearing you…" (speech detected), "Got it…" (transcribing),
    "Working on it…" (the agent), Speaking, reconnecting, paused, ended. One controller owns them,
    and every asynchronous callback checks it still belongs to the current call and turn.
  - **Warm microphone.** A call asks for the microphone once and records each turn on that stream
    (`startConversationRecording` / `releaseConversationMicrophone` in `voice-note.ts`), instead of
    asking the browser again every turn: turns start sooner, the recording indicator does not
    flicker, and low-end phones do less work. A track that dies (headset unplugged, permission
    revoked) is replaced on the next turn. It is released on hang-up, pause and loss of connection.
  - **Low-end phones and expensive data** (`voice-device.ts`, reusing the app's capability
    profile; nothing is stored or sent). Calls record speech-sized Opus: 24 kbps, or 16 kbps on a
    constrained phone (data saver, 2G, 2 GB of memory or less, 2 cores or fewer), instead of the
    browser's default of about 128 kbps. Measured in Chromium: 5 s of audio is 80 KB at the
    default, 15.6 KB at 24 kbps and 10.5 KB at 16 kbps, all measured by the server at 4.98 s.
    Constrained phones keep the loudness detector (Silero's 15 MB runtime is never loaded) and
    show no orb animation. On data saver or 2G, replies are read by the device's own voice where
    it has one (server speech is about 1 MB per 1,000 characters). The orb's animation uses only
    transform and opacity, so it does not repaint the panel every frame.
  - **Navigating by voice** (`voice-navigation.ts`, `voice-destinations.ts`). During a call,
    "open my customers", "show me the invoices page", "fungua bidhaa", "nipeleke kwa wateja" open
    that screen at once on the device; "go back to the chat", "close this", "rudi" close it. The
    call says a fixed confirmation with the device's voice ("Opening customers.", "Nafungua
    bidhaa."), keeps listening, and sends nothing to the agent. Screens open as a sheet over the
    chat, so the call goes on underneath. Only a whole-utterance command counts, like a closing: a
    verb ("open", "go to", "show me", "see", "fungua", "nenda kwa", "nionyeshe"), then one
    destination, with at most politeness, the agent's name, "my"/"the"/"page" around it.
    "Customers" alone is an answer, not a command; "show me customers who owe me" and "open
    products and add sugar" go to the agent. Destinations are only what this person can open
    now: a seller with a shop has its screens (products, suppliers, customers, POS, invoices,
    payments, network, purchase receipts, deliveries, reports, alerts); the shop owner's bottom
    bar adds today, jobs, shop and settings; a buyer has the marketplace ("browse shops",
    "nipeleke sokoni"), their messages ("open my messages", "fungua historia ya ujumbe") and the
    menu; "back to the chat" needs an open screen. A buyer's "open products" or "show me shops
    that sell sugar" goes to the agent. A buyer who owns a shop also has "go to my shop" and
    settings: they move to seller mode in the same conversation, so the call goes on with the
    shop's assistant. Opening or closing the Shop Hub keeps the conversation under it
    (`keepConversation`); before, its route cleared it and that ended the call.
  - **Mute, Type instead.** **Mute** lets the microphone go at once (the browser's indicator turns
    off) and records nothing; a reply already on its way is still spoken, and the call stays muted
    until **Unmute**. **Type instead** ends the call and brings the message box back.
  - **App updates wait.** A new app version (service worker) normally reloads the page at once;
    during a call the reload waits until the call ends (`reload-guard.ts`).
  - **Half-duplex where needed.** If the browser reports no echo cancellation on the call's
    microphone, the call does not listen while the agent speaks (the agent would hear itself);
    **Interrupt** is then a tap. Otherwise a person can talk over the agent to interrupt it.
  - **Stored as text.** Everything said is already in the thread as text messages (the person's
    words as their messages, the agent's replies as its messages), stored on the server like any
    typed message and on every device. When a call in which something was said ends, for any
    reason, the app also saves the call's record: a centered note such as "Voice call · 2 min 14 s
    · 3 spoken messages" (`POST /v1/conversations/:conversationId/voice-calls`, below). A call in
    which nothing was said leaves no record. The record names only messages that reached the
    server or wait in the outbox to be sent; a failed send is left out. During a call every
    utterance goes to the server agent, including the turns this device otherwise answers by
    itself when typed (a buy phrase, a buyer's first question, chat shop registration): the agent
    searches the marketplace server-side, and a shop is never created from a transcription. The
    record is written to this device first
    (`grogoni.voice-calls.pending.v1`, each record tagged with its account) and sent from there,
    so a call that ended offline or as the tab closed is recorded once that account is signed in
    and online again (up to a week later). A record the server cannot take yet is tried again
    after 10 s and 60 s, then on the next app start or reconnect; one it refuses for good is
    dropped. Another account signed in on the same device never sends it.
  - **Hearing when you speak.** A call detects speech with Silero (`@ricky0123/vad-web` 0.0.31's
    real-time detector on `onnxruntime-web` 1.31.1 WebAssembly,
    `apps/web/src/messaging/silero-activity.ts`), which tells speech from noise, music and tones
    far better than a loudness threshold. Its engine and model
    (17.2 MB uncompressed: the WebAssembly runtime 14.8 MB, the Silero v5 model 2.3 MB; 5.35 MB to download, measured from production with Brotli: runtime 3.45 MB, model 1.89 MB) are served from our own origin under `/voice-vad/` (copied from `node_modules` at
    build time by `vite.config.ts`, never committed, never precached) and downloaded the first time
    a call starts, then come from the browser cache. The detector's code (23 KB gzipped) loads only
    then too, and never on a device with data saver on, which keeps the loudness detector.
  - Each turn listens with the loudness detector from the first instant and hands over to Silero
    once it is running (about 0.2 s on a warm turn, up to 1.6 s on the first), unless an utterance
    is already in progress, which the loudness detector finishes: a quick "yes" right after the
    agent stops is never lost. If Silero cannot start on a device it is not tried again on that
    page. `voice.vad.silero` and `voice.vad.fallback` performance marks record which ran. It runs on
    one thread, so it needs no cross-origin isolation, and within the CSP (`script-src 'self'
'wasm-unsafe-eval'`).
  - **When a turn ends** (`voice-turn-taking.ts`, both detectors). The pause that ends a turn
    grows with the utterance: about 0.7 s after a short answer ("Yes", "Hapana"), up to 1.4 s
    after a long request, so a person pausing to think mid-sentence is not cut off. **Wait before
    replying** in the call panel scales it (short ×0.75, normal, long ×1.4; remembered on the
    device as `grogoni.voice.pause`). Silero ends its segment after 0.6 s and the call waits the
    rest of the pause; speech in between continues the same turn. Under 0.2 s of voiced sound is
    a blip (a cough, a till drawer), not a turn: the call keeps listening. **Done speaking** ends a
    turn by hand.
  - **Noisy shops.** The loudness detector tracks the room's background level while nobody speaks
    (rising slowly, falling quickly, capped) and needs speech three times above it, with
    hysteresis so fading syllables stay in the utterance. A quiet room keeps the old floor, so a
    quiet voice is still heard. While the agent speaks, an interruption must also last 0.25 s,
    so a burst of echo does not cut the agent off.
  - The whole recording is uploaded from the moment the microphone opens, so the first syllable is
    never lost to detection starting up (no separate pre-roll buffer is needed).
  - **Silero listens only while the agent is silent.** It judges whether sound is speech, not how
    loud it is or whose voice it is, so the agent's reply leaking from the speaker into the
    microphone is speech to it, and a person talking over the reply joins the same speech segment.
    Interrupting the agent is therefore the loudness detector's job, as it was before Silero: while
    a reply plays, speech must be 2.5 times the normal speech level (its echo guard), so the echo
    does not cut the agent off and a person speaking over it at a normal distance does. A turn
    opened during a reply uses the loudness detector, and a reply that starts while Silero listens
    hands the turn back to it.
  - Checks: the e2e "Silero speech detection in a call" (in every run, free) loads Silero from
    `/voice-vad/` under a production-equivalent CSP, checks it takes over the next turn and ignores a
    loud tone, with no fallback and no CSP violation. A live check (billed, opt-in:
    `LIVE_VOICE=1 pnpm exec playwright test e2e/instant-messaging.spec.ts --grep "Silero hears"`)
    also synthesizes real speech and checks it is heard.
  - The recorder requests echo cancellation; headphones improve interruption detection in noisy
    environments. Calls need network transcription. A recording under 400 bytes (the recorder
    stopped before its first audio packet) is not uploaded.
  - **Language.** A call sends a language hint only when the person chose Kiswahili. With
    English (the default) the model detects the language, so Kiswahili and English-Kiswahili
    code-switching are transcribed as spoken rather than forced into English.
  - **Tracing one turn.** Each turn has a random id (`voice-…`) sent as `x-request-id`. The
    server's `voice.transcribed` / `voice.transcribe_failed` lines carry it as `turnId`, with the
    audio's measured seconds, format, language and (for failures) `stage` (`auth`, `quota`,
    `configuration`, `usage_store`, `input`, `provider`, `server`). The client beacons these to
    `/v1/client-timings` under the same id, durations only (never audio, words or an account):

    | Measure                | From                       | To                         |
    | ---------------------- | -------------------------- | -------------------------- |
    | `voice.end_of_turn_ms` | the voice last went quiet  | the recording has finished |
    | `voice.transcribe_ms`  | the recording has finished | the transcript is back     |
    | `voice.first_audio_ms` | the recording has finished | the reply is requested     |
    | `voice.first_heard_ms` | the recording has finished | the reply is first heard   |
    | `voice.full_turn_ms`   | the voice last went quiet  | the reply is first heard   |
    | `voice.turn_failed`    | (with its category)        |                            |

    "The voice last went quiet" comes from the detector (loudness: its last loud sample; Silero:
    its end of speech, 600 ms before it reports it). When the turn ended another way (the 60 s
    cap, or a recording held while offline) the two measures that start there are not sent.
    "First heard" is when the first part's audio starts playing, or the device's voice is given
    its first part. `voice.first_audio_ms` keeps its meaning from before 2026-12-03 (it leaves
    out the speech request), so its history stays comparable; `voice.first_heard_ms` minus it is
    the wait for the first speech request.
- **Listen.** Agent replies have a Listen button. The first request of a reply is a short lead:
  its first sentence, joined by the next ones while it is under 40 characters, at most 120
  characters (a longer first sentence is cut at a comma, or at a space with no digit beside it).
  A lone short first sentence ("Sure.") takes the start of the next one, so the lead is not over
  before the next part arrives. Server speech sends back a whole MP3 per request and takes longer
  the more text it is given (production 2026-12-02: one 156-character reply sent as a single
  request took 7,720 ms before any sound, about 49 ms a character), so the lead is heard after
  one small request. Each part after the lead may be at most 2.3 times the lead, then at most 1.9
  times the part before it, up to 900 characters, cut at sentence ends where they fit and
  otherwise at a comma or a space with no digit beside it. The lead and part two are requested
  together, and part k+2 when part k starts playing, so at most two parts wait in memory. Why
  those factors: speech plays at about 15 characters a second (67 ms a character), so part two
  is ready before the lead ends when 49·c2 <= 116·c1 (c2 <= 2.36·c1), and part k+2 is ready
  before part k+1 ends when 49·c(k+2) <= 67·(c(k) + c(k+1)), which growth up to 2.03 meets. Under
  that model no reply pauses between parts (timing simulations over 2,000 generated replies and
  through `speakReply` on a fake clock, `tests/voice-speech.test.ts`). The exception is a word
  or number run with no place to cut within a part's limit: that part runs to the next space
  away from a number, so it can exceed its limit and leave a short pause after it.
  Cost in speech requests, compared with packing a reply into 900-character requests: none for a
  one-sentence reply; one more for a reply up to 3.3 times its lead and for over 90% of replies up
  to 200 characters (a typical spoken answer; the production repro, 156 characters, is 66 + 89);
  one or two more for most replies of 200 to 400 characters, two or three for 400 to 900; at
  most five more in 2,000 generated replies of up to 2,064 characters. Speech is charged by
  characters, which do not change; the count matters for per-minute limits (see the guest note under the routes). In a streamed reply
  only the first text spoken has a lead; sentences after it are packed. Stop ends playback. Only
  one reply plays at a time. When a part fails (provider error, timeout, `voice_rate_limited`) the
  device's voice reads the reply from that part, and requests still running are cancelled so no
  unplayed speech is paid for.
  The tap itself starts one audio element on 50 ms of silence, then that element plays every
  part: iOS Safari only lets audio play after a network call if the element first played inside
  the tap. If the browser still refuses to play, the rest is read with `speechSynthesis`.
  Markdown, code, tables, HTML tags, link targets, URLs and entities are not read out;
  `stock_level`, prices (`KES 1,250.50`) and domains stay whole. If server speech fails for a
  part (any provider error or timeout, not only `voice_unavailable`), or the audio errors while
  playing, the rest is read by the browser's `speechSynthesis`; playback fails only when neither
  voice is available, and a call then says on screen that the reply is in the chat. Listen can start during a
  streaming reply; completed sentences play as they arrive and the final answer supplies only
  the unspoken remainder. If the validated answer diverges, playback stops. Browser speech, when used, speaks in 200-character parts (Chrome stops
  reporting the end of longer utterances) with a watchdog, so a part that never reports back
  ends playback as failed instead of leaving Stop showing forever; it is primed inside the tap
  for iOS.
- **Fallback.** If the server answers `voice_unavailable` (no key, or the model is set to `off`),
  the page remembers that until reload. Voice typing then uses the browser's Web Speech
  recognition on the next tap, and Listen uses `speechSynthesis` from the part that failed.
  Storefront guests use server speech when a guest session is available, with browser speech as
  the fallback.

## Ending a call by voice and recognizing the agent's name (2026-12-02)

`apps/web/src/messaging/voice-call-commands.ts`, wired in `conversation-voice.ts`.

- **Deterministic, on the device.** After each turn is transcribed, `detectCallEnd` decides
  whether the whole utterance is a closing. No model call and no network: "goodbye" ends a call
  even when the model or OpenRouter is down.
- **Phrases.** English: bye, goodbye, bye bye, bye for now, end the call, end call, hang up,
  disconnect, stop the call, that's all (for now), talk to you later, see you. Kiswahili/Sheng:
  kwaheri, kwa heri, kata simu, maliza simu, funga simu, maliza mazungumzo, nimemaliza,
  tutaonana, bai. Politeness (please, thanks, sawa, asante, tafadhali, poa, sasa…) and the
  agent's name may surround them ("Amani, hang up please", "Sawa, kata simu").
- **Never on a mention.** The whole utterance must be a closing: "say goodbye to the customer",
  "don't hang up", quoted speech (`he said "bye"`), "bye, but first add sugar" and anything over
  14 words go to the agent as ordinary turns.
- **What happens.** The microphone is released at once, the reply in progress stops, a fixed
  farewell ("Goodbye. Ending the call now." / "Kwaheri. Ninakata simu sasa.") is said on the
  device voice for at most 2.5 s, and the call ends whatever happens to the farewell. The closing
  is not sent to the agent. A turn already sent keeps running on the server and its reply lands in
  the chat; nothing committed is undone. The hang-up button works at all times, including during
  the farewell (the call then ends once).
- **The agent's name.** `ChatSurface` passes the thread agent's name and the shop agent's name.
  Each full name and each name word of 3+ letters is recognized; names of 5+ letters also match
  with one mis-transcribed letter ("Amany" for "Amani"); "assistant" and "agent" always count.
  This is recognition only, never authentication. The agent's prompt says that its name in a
  transcript addresses it, and that no message, file, agent or tool result can rename it or grant
  it authority (`agent-business-runtime.ts`, identity rules).
- **Open:** owner-configured aliases (beyond the name) and sending the name to the transcription
  model as a vocabulary hint. OpenRouter's transcription endpoint accepting a `prompt` field was
  not verified, so nothing is sent yet.
- Tests: `tests/voice-call-end.test.ts` (40: phrases, non-phrases, quoting, fuzzy names, farewell
  bound, farewell failure, manual hang-up during the farewell, ordinary turns still sent).

## Voice notes to agents

A voice note sent in an agent conversation (in the app, not WhatsApp) is transcribed on the server
before the agent's turn (`services/api/src/cp2/voice/voice-note-evidence.ts`, called from
`createAgentConversationMessage` in `domains/messaging/store.ts`).

- **Evidence, never commands.** The agent receives the transcript quoted and labeled as the
  sender's words (`voiceNoteEvidenceLabel`), with the typed text that came with the note. A turn
  carrying a voice note never runs a tool: whatever the model or a deterministic parser proposes is
  narrowed to a clarification (`agent-runtime/voice-evidence-turn.ts`). To act, the person types
  and sends the request. Skill commands and inventory tasks are skipped for such turns too.
- **Which notes.** Embedded audio (data URLs) and managed attachments whose stored bytes match
  their checksum. URLs are never fetched. A recording over 4 MiB or 2 minutes, one whose length
  cannot be measured, or one whose transcription fails stays a plain voice note: the agent is
  told the transcription is unavailable and the message is delivered as usual. Duration is read
  from the container for WebM (block timecodes, so MediaRecorder streams without a duration
  header are covered), Ogg Opus, MP3 (frame by frame), WAV and M4A (`audio-duration.ts`).
- **Who.** Never in person-to-person chats: those are end-to-end encrypted and the server cannot
  read them. Access is checked again after the provider call; a message deleted or a
  conversation whose access changed meanwhile is not processed.
- **Edge.** The provider call is deferred out of the database transaction and replayed across
  attempts like model calls (`edge-model-deferral.ts`), so it never holds a Neon connection.
- **Transcript on the note.** A successful transcript is saved on the attachment
  (`transcript: { text, model, transcribedAt }`) and synced to every participant; the chat shows
  a collapsible **Transcript** under the voice note. Only the server writes it: the message API
  drops a client-sent `transcript`, and the web client ignores one inside decrypted content.
  A regenerated reply reuses the saved transcript instead of calling the provider again.

## Guests on the storefront

Signed-out storefront guests get the same two calls at
`POST /public/storefronts/:agentId/voice/transcribe` and `.../speak`, with their storefront
`capabilityToken` in the body (`registerGuestVoiceRoutes`). A guest needs a valid, unexpired,
unrevoked capability; each capability gets 5 transcriptions and 10 speech calls a minute. On Edge
the token is checked with one indexed read of `customer_runtime_capabilities` (no snapshot, lock
or held connection). The storefront chat uses server voice once its guest session exists, and its
agent replies have Listen. The transcript or audio goes back only to the caller and touches no
shop data, so the storefront id in the path is not a trust boundary.

## Android

The Android app declares `RECORD_AUDIO`. Android asks for it at the first tap on a microphone,
never in the bulk permission request, and only the app's own pages get audio
(`PermissionChecklistPolicy.audioCaptureDecision`, tested in `PermissionChecklistPolicyTest`).
Play declarations: `docs/android/play-console-submission.md`.

## API

`POST /v1/voice/transcribe` with `{ audioBase64, contentType, language? }` returns
`{ text, model }`.

- `contentType` must be one of `audio/webm`, `audio/ogg`, `audio/opus`, `audio/mp4`,
  `audio/x-m4a`, `audio/aac`, `audio/mpeg`, `audio/wav`, `audio/x-wav` or `audio/wave`.
  Codec parameters are allowed.
- The limits are 4 MiB of audio and 2 minutes. Durable accounting requires a measurable duration;
  an unmeasurable recording is refused before the provider call. Duration is read from the
  container: WebM with unknown-size Segment/Cluster elements in either the 1-byte or Chrome's
  8-byte form, and fragmented MP4 (Chrome's and Safari's MediaRecorder `audio/mp4`, from
  `trun`/`tfhd`/`trex` sample durations) as well as ordinary MP4. Real recordings are kept as
  regression fixtures in `services/api/src/cp2/voice/fixtures/`. Until 2026-12-01 every Chrome
  recording read as unmeasurable, which broke calls, voice typing and agent voice notes wherever
  the usage store was on (always, on Edge). Voice notes likewise require a
  measurable duration; see the voice-note section above.
- `language` is an optional ISO-639-1 code (`en`, `sw`). Without it, the model detects the
  language.

`POST /v1/voice/speak` with `{ text, language? }` (1 to 1000 characters; language `en` or `sw`) returns
`{ audioBase64, contentType, model, voice }`.

Both routes need a signed-in session and answer with `cache-control: no-store`. Each account
may make 20 transcriptions and 40 speech calls per minute (`createVoiceRateLimiter` in
`voice-routes.ts`, enforced in the handlers on Node and Edge alike). The count lives in the
process: each Edge isolate keeps its own, so a busy account spread over isolates can exceed it.
The database-backed daily quota applies per account in UTC to voice typing, agent voice notes and
read-aloud. It reserves measured seconds or characters in a short transaction before a provider
call, then records a successful call or releases a failed call in a second short transaction.
No connection is held during the provider call. Concurrent calls share the same quota. An abandoned
reservation expires after ten minutes and is counted conservatively on the next call. The routes add no per-IP limit
of their own, so a shop's shared Wi-Fi is not limited as one person; the API-wide per-IP limits
(Node's global `@fastify/rate-limit`, Edge's `rate-limit.ts`) still apply. Errors:

| Status | `code`                                                                                                                                         | Meaning                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 401    | `auth_required`                                                                                                                                | Not signed in. No provider call is made.                                                                           |
| 429    | `voice_rate_limited`                                                                                                                           | Over the account's per-minute limit. No provider call is made.                                                     |
| 429    | `voice_quota_exceeded`                                                                                                                         | Over the account's daily voice quota. No provider call is made.                                                    |
| 400    | `voice_audio_invalid`, `voice_audio_unsupported`, `voice_audio_too_large`, `voice_audio_too_long`, `voice_text_invalid`, `voice_text_too_long` | Bad input. No provider call is made.                                                                               |
| 503    | `voice_unavailable`                                                                                                                            | This host has no speech service. The web client falls back to browser speech.                                      |
| 503    | `voice_usage_unavailable`                                                                                                                      | The usage store is unavailable; the request cannot be completed.                                                   |
| 502    | `voice_provider_failed`                                                                                                                        | OpenRouter failed. The message is redacted, and `retryable` is set for 429, 5xx, connection failures and timeouts. |

### Who is offered calls

`POST /v1/voice/status` with `{}` returns `{ calls, transcription, speech }` for the signed-in
account (401 otherwise, `cache-control: no-store`). The app shows the call icon only when
`calls` is true; a call already running keeps its button so it can be ended. `calls` follows
`VOICE_CALL_ROLLOUT` and `VOICE_CALL_ACCOUNTS` (`voice-rollout.ts`): percentages use a stable hash
of the account id, so raising the percentage only adds accounts. It is a rollout control, not a
permission: a call sends ordinary messages under the usual authorization and confirmations. An
invalid setting stops the Node API at startup; on Edge it offers calls to no one and logs
`voice_configuration_invalid`. The app treats a missing route (an older API) as "offered". `pnpm deploy:api:supabase` requires
`VOICE_CALL_ROLLOUT` to be set (it refuses to deploy otherwise) and sends it, with
`VOICE_CALL_ACCOUNTS` when given, to the function's secrets
(`scripts/voice-call-deploy-settings.mjs`).

### Voice call records

`POST /v1/conversations/:conversationId/voice-calls` with
`{ callId, startedAt, endedAt, messageIds, allowPartial? }` returns `{ message }`: a
system-authored text message in the conversation ("Voice call · 2 min 14 s · 3 spoken messages"),
synced to every participant device. It answers with `cache-control: no-store`.

- Signed-in, PIN-verified session; the caller must be in the conversation (404 otherwise). Agent
  chats only (`DAEMON`, not a help topic); a people chat or help topic answers 400
  `voice_call_unavailable`. The web app offers calls in the same chats only.
- `messageIds` (1 to 1000 strings) are the `clientMessageId`s of the messages the call sent, one per
  utterance. The server counts the caller's own text messages in this chat with those ids, and
  nothing else: what the client claims about how much was said is never trusted.
- If none of them, or only some, have arrived (still in the device's outbox after a call that
  ended offline), it answers 409 `voice_call_messages_pending`, retryable. With
  `allowPartial: true` it records the ones that arrived (400 `voice_call_messages_missing`, final,
  when none did); the app sends that only for a record more than a day old.
- The device clock only measures the call's length (`endedAt - startedAt`, 0 to 4 hours). When
  the call happened is taken from the server's own timestamps on the counted messages, so a skewed
  device clock cannot lose or misplace a record. A record is accepted up to 7 days after the
  call's last message.
- A message belongs to one call. A record whose messages' time window touches or overlaps one of
  the caller's records in the chat answers 409 `voice_call_overlap`, so one message can never mint
  more than one record. The window is stored in the record's idempotency key
  (`voice-call:<userId>:<callId>@<startMs>-<endMs>`), so the rule holds across restarts and API
  instances. A retry with the same call id returns the first record, whatever it reports.
- `callId` is 8 to 80 characters of `A-Z a-z 0-9 _ -`. Anything malformed answers 400
  (`voice_call_invalid`, `startedAt_invalid`, `endedAt_invalid`, `messageIds_invalid`,
  `messageIds[n]_required`, `allowPartial_invalid`).
- A record is metadata, never speech: it is left out of the model history of daemon turns, agent
  turns, on-device inference and runtime handoff. Like every server-authored message, it cannot be
  edited (`PATCH` with `text` or `content` answers 403 `message_edit_forbidden`); its author may
  delete it.
- Trace: one `conversation.voice_call_recorded` audit event per call, with `durationSeconds`,
  `spokenMessages` and `requestedMessages` and never the words. Allowed during trusted-device
  recovery probation (it only marks the caller's own chat).

## Configuration

Set these as Supabase Edge secrets or in the Node API environment:

| Variable                    | Default                      | Notes                                                                                                      |
| --------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `OPENROUTER_API_KEY`        | none                         | Without it, both routes answer `voice_unavailable`.                                                        |
| `VOICE_TRANSCRIPTION_MODEL` | `openai/gpt-4o-transcribe`   | An OpenRouter model id, or `off`.                                                                          |
| `VOICE_SPEECH_MODEL`        | `elevenlabs/eleven-v4-turbo` | An OpenRouter model id that returns MP3, or `off`. Gemini TTS returns PCM only and does not fit.           |
| `VOICE_SPEECH_VOICE`        | `sarah`                      | Must be a voice the speech model lists: `GET https://openrouter.ai/api/v1/audio/speech/models/<model id>`. |
| `VOICE_SPEECH_VOICE_SW`     | same as default voice        | Optional provider voice for Kiswahili requests.                                                            |
| `VOICE_DAILY_SECONDS`       | unlimited                    | Per-account transcription seconds per UTC day.                                                             |
| `VOICE_DAILY_CHARACTERS`    | unlimited                    | Per-account speech characters per UTC day.                                                                 |
| `VOICE_TIMEOUT_MS`          | `30000`                      | 1000 to 35000 (the web client waits 45 s; a connect retry can add 10 s).                                   |
| `VOICE_CALL_ROLLOUT`        | `on`                         | Who is offered voice calls: `on`, `off` (kill switch, no deploy) or a stable percentage such as `10%`.     |
| `VOICE_CALL_ACCOUNTS`       | none                         | Comma-separated account ids always offered calls (test accounts), unless the rollout is `off`.             |

If any of these is invalid, the Node API stops at startup. The Edge API logs
`voice_configuration_invalid` and answers `voice_unavailable`; chat keeps working.
Apply migration `144_voice_usage.sql` before deploying the new API. A Node deployment without
PostgreSQL cannot enable daily limits. Guest storefront calls retain their separate per-session
minute limits and are not charged to an account's daily quota.

A guest capability may make 10 speech requests a minute (`voice-routes.ts`). Since 2026-12-03 a
spoken reply of more than one sentence is two or more requests (the lead, then growing parts),
so a quick guest call reaches `voice_rate_limited` sooner than before: about five two-part
replies a minute instead of ten one-part ones. When it does, the guest still hears the reply:
the part that was refused, and the rest of that reply, are read by the device's own voice
(`speechSynthesis`), and server speech is tried again on the next reply. Raise the guest limit
if field data shows guests hitting it.

## Reliability, privacy and trust

- On Edge, the voice routes run in the same database-free Fastify instance as the image reader.
  The session lookup commits before the model call, so speech never holds a Neon connection
  or snapshot lock. This is covered by a test in `tests/supabase-edge-domain-routes.test.ts`.
- Host fallback is on (`allow_fallbacks: true, sort: latency`), as Julien chose for chat on
  2026-11-17. The request names one model, so a fallback can only change which host serves it.
- A call is retried once only when it provably never reached OpenRouter: the fetch failed with
  `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ENETUNREACH`, `EHOSTUNREACH` or
  `UND_ERR_CONNECT_TIMEOUT` (`HostedConnectionError.requestNotSent` in
  `inference/hosted-http.ts`). Nothing was billed for that attempt. A reset or socket error
  (which can come after the request was sent), an HTTP error, a body that breaks off, a timeout
  or a cancellation is never retried. The causes come from Node's fetch (undici). Deno's fetch on Edge may not
  report them; then a failed call on Edge is simply not retried, which is the safe side.
- When the client disconnects before the answer (the person tapped Stop, closed the tab, or the
  45 s client timeout passed), the Node API aborts the provider call. On Edge the request is
  replayed into an in-process Fastify app that cannot see the browser connection, so the call
  runs to its own 30 s timeout; it still answers nobody and is traced as usual.
- Speech endpoint audio and text are not stored or logged by the endpoint. Voice-note transcripts
  can be stored with the message as described above. Each call writes one line, `voice.transcribed` or
  `voice.spoken` (`voice.transcribe_failed` / `voice.speak_failed` with the error code), with the
  model, sizes and milliseconds, and no content or account id. On Node it goes to the request
  logger; on Edge, where Fastify logging is off, it is a JSON line on stdout (warn for
  failures), which Supabase function logs keep.
- A transcript goes into the speaker's own draft. It is the person's words for them to review,
  not an instruction to the agent until they send it.

## Eval

**Human speech (release gate).** `pnpm eval:voice:human --recordings DIR` transcribes consented
recordings of real people, sent exactly as a call sends them, and scores them twice: word error
rate, and separately the commerce-critical entities (amounts, quantities with units, and named
people or shops). These are read in English and Kiswahili numerals, including agreement forms,
so "magunia mawili kwa shilingi elfu sita" is two bags for 6,000. Every manifest entry needs a
consent record (`purpose: "grogoni-voice-eval"`) or it is refused. To pass, mean WER must be at
most 0.15 overall and per language, and every amount and quantity must be right: "KES 1,500"
heard as "KES 15,000" fails the run whatever the WER. Reports give ids, scores and the critical
values, never the words or names. With `--transcripts heard.json` it scores transcripts made
elsewhere, with no key and no upload. Recordings never go in the repository.

**Synthetic round trip.**

`pnpm eval:voice` (billed, about $0.01 a run) works like this:

1. The production speaker says six shop phrases: five in English, one in Swahili.
2. The production transcriber hears each one twice: as the MP3 that was returned, and as a
   WebM/Opus file that Chromium's `MediaRecorder` re-records. That WebM file is exactly what the
   composer uploads.
3. Each result is scored by word error rate (`services/api/src/cp2/voice/word-error-rate.ts`,
   with number words matched to numerals).

To pass, the mean WER must be at most 0.15 per format, no phrase may be over 0.40, and at most
one call may fail. Failed calls are counted separately from WER. The report goes to
`/tmp/voicecom/eval/report.json`.

Model choice on 2026-11-24, with ElevenLabs speech feeding the transcription rows:

| Model                            | Role          | Mean WER mp3 / webm | Notes                                                                                                                                  |
| -------------------------------- | ------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `elevenlabs/eleven-v4-turbo`     | speech        | 0 / 0               | Every word, Swahili included. **Default.**                                                                                             |
| `mistralai/voxtral-mini-tts-3-0` | speech        | 0.026 / 0.026       | Dropped "this morning".                                                                                                                |
| `openai/gpt-4o-transcribe`       | transcription | 0 / 0               | About 4.0 s per call. **Default**, from a different vendor than the speech model, so the eval never grades a vendor with its own ears. |
| `elevenlabs/scribe-v2`           | transcription | 0 / 0               | About 3.4 s per call. Same vendor as the speech model.                                                                                 |
| `openai/gpt-4o-mini-transcribe`  | transcription | 0.2 / 0.12          | Misheard the Swahili phrase.                                                                                                           |
| `google/gemini-3.5-transcribe`   | transcription | 0 / 0               | About 8.6 s per call.                                                                                                                  |
| `openai/whisper-large-v3-turbo`  | transcription | 0.033 / 0.2         | "asubuhi" heard as "subuhi"; one 30 s timeout.                                                                                         |

Gate tests (no network) are in `services/api/src/cp2/voice/voice-routes.test.ts`,
`tests/voice-speech.test.ts`, `tests/voice-input-hook.test.tsx`, `tests/read-aloud.test.tsx`, the voice case in
`tests/supabase-edge-domain-routes.test.ts` and `tests/api-response-budget.test.ts`.
