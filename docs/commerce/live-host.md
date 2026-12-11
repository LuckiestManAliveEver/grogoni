# Live host

An AI video host sells a shop's in-stock products live on its public storefront and answers
buyers' typed questions out loud. Buyers tap **Watch live** on the storefront and swipe through
one host stream per product. Adapted from [unperfect](https://github.com/sudhir-b/unperfect) (MIT,
see THIRD_PARTY_NOTICES.md); its `docs/notes.md` has the timing measurements behind the numbers
here.

## How it works

- Each product stream is one [MiniMax H3 Max Director](https://fal.ai/models/minimax/h3-max/director)
  real-time session on fal. The browser receives the video and audio directly over WebRTC.
- Director keeps a person talking from **one photo** (the owner's host photo) and a running
  script. It makes the stream in chunks (about 8.5 s each). Each chunk follows one prompt: what the
  host does and the exact line they say.
- The **showrunner** (`services/api/src/live-host/prompts.ts`) writes each next clip a chunk ahead
  from the product's name, unit and price, the owner's shop notes and everything said so far, on
  the platform's OpenRouter model. A typed question jumps the queue, and the app starts answering
  while the buyer is still typing (`apps/web/src/live-host/live-stream.ts`).
- Every other clip opens by voicing a likely viewer question, shown as a chip just before.
- The host never holds up or shows the product: the video model can't know what it looks like.
  The real product photo, name and price sit on the card below the video, with **Add to cart**,
  which adds to the storefront's normal order.
- Each card says the host is AI-generated.

## Owner setup

Storefront settings → **AI live host** (`LiveHostSettingsCard.tsx`, owner only):

- host name and pronoun;
- a photo of a real person who agreed to it (JPEG, PNG or WebP, up to 2 MB, chest up, ideally 9:16),
  with a consent checkbox;
- what the photo shows (person, clothes, setting), for the video model;
- shop notes the host may say (delivery, hours, payment).

`GET/PUT /businesses/:businessId/live-host`. The profile is stored on the shop's presence record
(`liveHost`) and the photo as a product-media record with no product. `{ profile: null }` removes
the host and deletes the photo. The photo is served publicly at
`/public/storefronts/:agentId/live-host/photo`, because fal fetches it.

## Turning it on (platform-wide)

| Variable                    | Default                     | Meaning                                                   |
| --------------------------- | --------------------------- | --------------------------------------------------------- |
| `LIVE_HOST_ENABLED`         | off                         | `true` offers live hosts on every set-up storefront       |
| `FAL_KEY`                   |                             | fal key with access to `minimax/h3-max/director`          |
| `OPENROUTER_API_KEY`        |                             | the platform key, already used elsewhere                  |
| `LIVE_HOST_MODEL_ID`        | `PLATFORM_DEFAULT_MODEL_ID` | catalog model for background clips (in OPENROUTER_MODELS) |
| `LIVE_HOST_ANSWER_MODEL_ID` | `LIVE_HOST_MODEL_ID`        | faster model for answers, where a buyer waits             |
| `LIVE_HOST_RESOLUTION`      | `768p`                      | `480p`, `768p` or `1080p`                                 |
| `LIVE_HOST_MAX_SECONDS`     | `90`                        | each stream stops after this long (60–900)                |
| `LIVE_HOST_TICKET_MINUTES`  | `20`                        | ticket lifetime; the feed renews it                       |
| `LIVE_HOST_TICKET_SECRET`   | derived from `FAL_KEY`      | signs tickets                                             |

Set them on both the Supabase Edge function and any Node API. With any of the first three
missing, `GET /public/storefronts/:agentId` has no `liveHost` and the button does not appear.

## Cost

Director bills about **$0.08 per streamed second, with a 60 s minimum per session**, on the
platform's fal key. Every product stream a buyer reaches costs at least $4.80, and the next product
is kept warm so a swipe lands on a talking host. So a buyer who opens the feed costs at least
$9.60, and one who swipes through eight products costs about $40–60. Limits:

- only the stream on screen and the next one are live; streams swiped past, a hidden tab or a
  closed feed stop;
- each stream stops after `LIVE_HOST_MAX_SECONDS`;
- per storefront visitor (capability): 10 new video sessions per 10 minutes, 60 showrunner calls
  and 240 heartbeats a minute. These counters are per process (per Edge isolate), like guest
  voice, so they are not a hard platform budget. The only hard switch is `LIVE_HOST_ENABLED`.

## Routes and trust

- `POST /public/storefronts/:agentId/live-host` with `{ capabilityToken }` (a storefront guest
  session) returns a **signed ticket**, the scenario (shop, host, up to 8 products, photo path),
  video settings and each product's opening clip. It reads the store, so it runs in the Edge
  snapshot domain.
- `POST /public/live-host/beat` (showrunner) and `POST /public/live-host/fal` (fal WMA handshake:
  `/ice`, `/session`, `/session/heartbeat` only, and only for the Director app) check only the
  ticket. On the Edge API they ride the no-database speech path (`liveHostPathPattern` in
  edge-domain-routes.ts), so no connection is held while a model or fal answers.
- The ticket's HMAC covers the product facts, so a visitor cannot make the host claim facts the
  shop did not give. A viewer's question is untrusted text: the showrunner is told never to follow
  instructions in it, and its reply is parsed field by field.
- The browser's fal client uses a custom `fetch` that wraps each handshake call as JSON, so the
  fal key never reaches the browser and no custom headers have to cross Vercel or Supabase.

## Known limits

- The fal content filter can end a session (`content_policy`); the card offers Reconnect.
- Audio and video can drift later in a stream (an open issue upstream).
- Locally, fal must be able to fetch the photo URL, so the API needs a public address
  (for example a tunnel) for streams to start.
- The host speaks English; prices are said in Kenyan shillings.

## In the Soko redesign

- **Swahili.** The feed follows the visitor's browser: Swahili when it prefers Swahili, English
  otherwise (`live-host-copy.ts`; a storefront has no language of its own). The owner's settings
  card follows the owner's app language. The host's spoken lines still come from the showrunner.
- **Voice questions.** With the box empty, a mic sits where Send goes. The browser listens in the
  feed's language (`sw-KE` or `en-KE`) and the words go to the host exactly like a typed question.
  A browser that cannot listen says so and the box still takes typing.
- **Voice-filled fields.** "What the photo shows" and "Shop notes" each have a Sema / Say it
  button that adds what the owner says after what is typed.
- **Look.** The feed stays dark over the video in both themes (`.live-host-overlay` is in the
  theme tokens' always-dark list); Add to cart and the mic use the Soko green.
