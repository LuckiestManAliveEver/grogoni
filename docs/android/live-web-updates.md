# Live web updates in the Android app

`apps/web` is the one application for every platform. The Android app carries a copy so it opens
offline. Live updates keep that copy current: when a change reaches `main` and CI passes, installed
apps fetch the new web build themselves. A new APK is needed only for native (Kotlin) changes.

Needs app version code 6 or later. iPhones and computers use the website, which is always current.

## What happens

1. `.github/workflows/android-web.yml` builds the web app from the tested commit, signs it and
   uploads it to the `android-web` GitHub Release. A commit is skipped if main has already moved on:
   the newer one is published when its own CI passes.
2. The app checks `https://grogoni.com/android/web-update` (a redirect to that release) when it
   opens and about every 12 hours, only while online. On metered connections it downloads at most
   one new build a day (an interrupted download still continues). The build comes as two zips, and one whose files the phone already has is
   skipped: usually only the 3 MB application zip is fetched.
3. The new build is used the next time the app is opened after being fully closed.

## What the app refuses

The web code can reach SMS and contacts through the native bridge, so the app runs a build only if:

- its list of files is signed by the key in `config/android-web-update.json` (ECDSA P-256);
- every file matches that list;
- it was signed after the packaged build was made, and is not older than any build installed before;
- this app version can run it (`minHostVersionCode`).

Otherwise it keeps what it has. A new build is on trial until its page stays up for two seconds.
After five openings without that, the app returns to the last build that worked, or the packaged
one, and does not try that build again. Debug builds never update: they run the code packaged in
them.

Limits: the trial catches a page that does not start, not a feature that misbehaves (roll back for
that). Files are checked when downloaded, not at each opening; they are in app-private storage.

## Set up once

The private key is in `backups/android-release/web-update-key.pem` on the release machine (ignored
by Git, mode 0600). **Back it up.** Whoever holds it controls code that runs in every installed app.

1. In the repository settings, create an environment `android-web` that deploys from `main` only.
2. Store the key in it:
   `gh secret set ANDROID_WEB_SIGNING_KEY --env android-web < backups/android-release/web-update-key.pem`
3. Turn it on: `gh variable set ANDROID_WEB_UPDATES_ENABLED --body true`
4. Release version code 6 ([direct installation](../direct-android-installation.md)). Users install
   it once.

## Roll back, pause, replace the key

- **Roll back:** Actions > Android web update > Run workflow, with the full SHA of the good commit.
  CI must have passed for it on main. It is signed as the newest build. Revert the bad commit too, or the next merge, or a re-run of its CI, publishes it again.
  Commits from before live updates cannot be published: revert on main instead.
- **Pause:** `gh variable set ANDROID_WEB_UPDATES_ENABLED --body false`.
- **Replace the key** (lost or exposed): remove the secret, generate a new key, commit its public
  half, and release a new APK. Apps with the old key trust only the old one until they are updated.

## Native features

When `apps/web` starts to depend on a new native method, release that APK first, then raise
`minHostVersionCode`. Older apps stay on the last build they can run.

## Tests

- `tests/android-web-update.test.ts`: packing, signing, the workflow's key isolation.
- `WebBundleStoreTest.kt`: signature, rollback, path, corruption and crash-guard refusals.
- `WebBundleInstrumentedTest.kt`: the real app on an emulator serves a signed build.
