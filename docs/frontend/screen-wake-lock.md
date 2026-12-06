# Screen wake lock

Status: implemented and tested (web, Android host), 2026-12-05. Not deployed. The Android host
change still needs a device build (`pnpm android:check`) and the on-device checks listed under
[Testing](#testing).

Grogoni keeps the screen awake while someone is signed in and using it, touch or no touch: a
hands-free voice call, an agent working through a task, a receipt being read. When Grogoni leaves
the foreground the phone's normal screen timeout and lock apply again at once.

People can turn this off under **Settings → Display → Keep screen awake while using Grogoni**
(also in the menu, under Appearance). It is on by default and saved on the device.

## How it works

One `WakeLockManager` (`apps/web/src/wake-lock/wake-lock-manager.ts`) owns the app's only screen
wake lock. Features never request locks themselves. They hold a claim:

```ts
useScreenWakeLock("voice-call", inCall);
```

Claims are counted. The lock is wanted only while **all** of these hold:

| Condition                          | Source                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------- |
| The setting is on                  | `wake-lock/screen-wake-preference.ts` (`grogoni.keep-screen-awake`)         |
| A Grogoni session is open          | `useWakeLockAuthentication` in `GrogoniApplication` / `DeviceMessagingPage` |
| The page is visible                | `visibilitychange`, `pagehide`/`pageshow`, `freeze`/`resume`                |
| At least one feature holds a claim | `useScreenWakeLock(feature, active)`                                        |

### Backends

| Host                                 | Backend                                                              |
| ------------------------------------ | -------------------------------------------------------------------- |
| Browser, installed PWA               | `navigator.wakeLock.request("screen")`                               |
| Installed Android app (WebView)      | `FLAG_KEEP_SCREEN_ON` through the native channel (`setKeepScreenOn`) |
| Older Android app without the method | Falls back to the web API if the WebView has it, else unsupported    |

Android WebView does not expose the Screen Wake Lock API, so the installed app asks the host.
`ScreenWakePolicy` (`apps/android/.../ScreenWakePolicy.kt`) sets the window flag only while
`MainActivity` is resumed: it is cleared first thing in `onPause`, restored in `onResume` if the
page still asks, and forgotten on every page load. A request that arrives after the activity paused
never sets it.

### Lifecycle

- **Hidden / pagehide / freeze:** the lock is released (browsers also release it themselves).
- **Visible / pageshow / resume / focus:** reacquired if still wanted.
- **A lock that resolves after it stopped being wanted** (hidden, signed out, setting off while
  the request was in flight) is released immediately.
- **Duplicate requests:** at most one request in flight and one sentinel, whatever the number of
  claims. One set of lifecycle listeners for the whole app; `dispose()` removes them all.

### Refusals and retries

There are no retry timers.

- `NotAllowedError` (battery saver, OS policy, page not focused): status `blocked`. Retried only on a
  lifecycle signal or a genuine `pointerdown`/`keydown`, with backoff (5 s, doubling, up to 5 min).
  The backoff resets when Grogoni comes back to the foreground.
- A lock the system drops while the page stays visible is reacquired at most 3 times per foreground
  stretch, then left alone until the next one.
- `NotSupportedError`, `SecurityError` (permissions policy) or no API at all: status `unsupported`,
  never retried. Settings → Display says so.

## Features that hold a claim

| Feature                 | Where                                             | While                                                                |
| ----------------------- | ------------------------------------------------- | -------------------------------------------------------------------- |
| `app-foreground`        | `GrogoniApplication`                              | Always (subject to the shared conditions)                            |
| `messaging`             | `ChatSurface`, `DeviceMessagingPage`              | A human conversation is open                                         |
| `agent-conversation`    | `ChatSurface`                                     | An agent conversation is open, or a reply is being sent or generated |
| `voice-call`            | `useConversationVoice`                            | In a call                                                            |
| `agent-task`            | `DaemonExecutionStatus`, `InventoryTaskCard`      | Queued, running, awaiting approval or verifying                      |
| `camera-ocr`            | `ProductCapturePanel`, `ReceiptChecksPanel`       | Open                                                                 |
| `inventory`             | `ProductSurface`                                  | Open                                                                 |
| `financial-transaction` | `PaymentSurface`, `PosTerminal`, `InvoiceSurface` | Open                                                                 |
| `marketplace`           | `HomeMarketplace`, `CatalogueBrowsePanel`         | Open                                                                 |
| `business-dashboard`    | `MerchantWorkspaceDashboard`, `ReportsSurface`    | Open                                                                 |
| `onboarding`            | `BusinessSetupPanel`, `MarketplaceOnboardingCard` | Open                                                                 |

`app-foreground` alone already keeps a signed-in session awake. The feature claims keep the lock
in surfaces outside the owner shell (the Android carrier messenger), show in
`screenWakeLock().getSnapshot().holders` for diagnostics, and keep working if the app-wide claim is
ever narrowed (for example, a future "only during calls and tasks" setting).

The public storefront (`PublicStorefrontChat`) is deliberately not included: it is a separate,
signed-out root with no Grogoni session to check.

## Security

The wake lock only stops the display timing out. It does not, and is tested not to
(`tests/screen-wake-lock-security.test.ts`):

- Read or change authentication, sessions, refresh tokens or step-up state. The manager has no API
  access at all.
- Hold the lock without an open session. Sign-out, session expiry and revocation clear `session` in
  the owner shell, which releases the lock, so the sign-in screen and every authentication prompt
  keep the normal timeout.
- Override session revocation or high-risk authentication. Revoked sessions still fail their next
  request and the 5 s stream re-checks; actions that need recent authentication still need it
  within 15 minutes (`requireRecentlyAuthenticatedSession`).
- Stop manual locking. Neither the API nor `FLAG_KEEP_SCREEN_ON` affects the power button or the
  keyguard; no `FLAG_SHOW_WHEN_LOCKED`, `FLAG_DISMISS_KEYGUARD` or `setTurnScreenOn`.
- Stay on in the background. Cleared on hide/pause on both backends.
- Change global settings. No `Settings.System.SCREEN_OFF_TIMEOUT`, no `WRITE_SETTINGS` permission.
- Hold the CPU awake. No `PowerManager` wake lock; the window flag needs none.
- Fake activity. No looping video, no synthetic touch, pointer or mouse events.

The SMS gateway (`sms/`: receivers, WorkManager jobs) never reads this state, so it works
exactly as before with the screen off. WhatsApp runs in the shop's OpenClaw gateway, not on the
phone.

## Inactivity audit

Grogoni has no client-side inactivity lock: no timer watches touches or keys, so a voice call or a
running task with no touch cannot be classified as inactivity on the device. The controls that
exist are server-side and request-driven:

| Control                   | Rule                                                                  | Effect of long touch-free use                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access cookie             | 15 min (`SESSION_ACCESS_TTL_SECONDS`)                                 | The next request gets 401; `apiFetch` refreshes once and retries. Voice speech calls (`postVoice`) use `apiFetch`, so a call outlives the cookie. |
| Session inactivity        | 30 days (`SESSION_INACTIVITY_TTL_DAYS`), extended on refresh rotation | Any request during a call or task keeps it alive.                                                                                                 |
| Session absolute lifetime | 180 days                                                              | Unchanged; ends the session whatever the activity.                                                                                                |
| Recent authentication     | 15 min since PIN/sign-in, for high-risk actions                       | Unchanged and intended: a long call does not count as re-authentication.                                                                          |
| Stream re-authorisation   | Turn and message streams re-check the session every 5 s               | Unchanged; revocation ends a running stream.                                                                                                      |

Conclusion: foreground interactions and ongoing voice conversations are not misclassified as
inactivity, and no change was needed. All security controls above are preserved.

## Browser limitations

| Host                                                | Behaviour                                                                                                                                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome / Edge / Samsung Internet (Android, desktop) | Supported. May refuse in battery saver; Grogoni shows "not allowing it right now" and tries again on return.                                                                        |
| Installed PWA (Chrome on Android)                   | Supported, same as Chrome.                                                                                                                                                          |
| Safari 16.4+ (iOS, macOS)                           | Supported. Home-screen web apps on older iOS had a WebKit bug (reported fixed in iOS 18.4) where the request succeeds but the screen still sleeps; check on the target iOS version. |
| Firefox 126+                                        | Supported.                                                                                                                                                                          |
| Firefox before 126, other old browsers              | No API: shown as unsupported, normal timeout.                                                                                                                                       |
| Android WebView                                     | No API. The Grogoni Android app uses `FLAG_KEEP_SCREEN_ON` instead; other WebView hosts get the normal timeout.                                                                     |
| Embedded frames                                     | Refused unless the frame is allowed `screen-wake-lock` by permissions policy. Grogoni does not run in frames.                                                                       |
| Headless browsers (test runners)                    | `chrome-headless-shell` refuses (`NotAllowedError`); full Chromium in new-headless mode grants.                                                                                     |

Every host: the lock is only a request. The OS may still turn the screen off (critical battery,
proximity sensor during a phone call, power button).

## Testing

Automated:

- `tests/wake-lock-manager.test.ts`: conditions, claim counting, no-touch persistence,
  hide/show, pagehide/pageshow, freeze/resume, sign-out, setting off/on, late locks, unsupported,
  refusal backoff with no timers, system releases, synchronous throws, listener cleanup, native
  channel (only changes sent, fallback for older builds, unsupported).
- `tests/screen-wake-lock-hooks.test.tsx`: one request for many claims under StrictMode, release on
  unmount and sign-out, setting changes.
- `tests/screen-wake-preference.test.ts`, `tests/keep-screen-awake-setting.test.tsx`: default on,
  saved per device, cross-tab, Settings → Display UI and notes.
- `tests/screen-wake-lock-security.test.ts`: the security list above.
- `apps/android/.../ScreenWakePolicyTest.kt`: flag only while resumed, cleared on pause, restored
  on resume, late requests ignored, reset on page load.

Checked by hand against real Chromium (new headless, Playwright), 2026-12-05: acquired with no input
and held for minutes; released on setting off and on sign-out, reacquired on setting on;
`pagehide` released the real sentinel and `pageshow` reacquired it with one request; no duplicate
requests. `chrome-headless-shell` refused, and the manager settled on `blocked` after one request.

Still to check on devices before release (this environment has no Android SDK or device):

- Grogoni Android app: screen stays on through a 20-minute voice call and an agent task without
  touch; home button, app switcher and power button each clear it (`adb shell dumpsys window |
grep -i KEEP_SCREEN_ON`); returning restores it; carrier SMS still sends with the screen off;
  battery saver on.
- Installed PWA and Chrome on a low-end Android phone: same, plus Settings → Display off.
- Safari on iOS, Firefox: the unsupported/limited notes above.
- Session expiry and revocation during a call: the sign-in screen appears and the screen times out
  normally.
