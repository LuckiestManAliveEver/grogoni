import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// What the screen wake lock must never do (docs/frontend/screen-wake-lock.md, "Security").

const read = (path: string) => readFileSync(path, "utf8");
/** Code only: the comments explain what is deliberately not used, and name it. */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const wakeLockDir = "apps/web/src/wake-lock";
const wakeLockSources = readdirSync(wakeLockDir).map((name) => read(join(wakeLockDir, name)));
const androidRoot = "apps/android/app/src/main";
const mainActivity = read(`${androidRoot}/java/market/grogoni/app/MainActivity.kt`);
const policy = read(`${androidRoot}/java/market/grogoni/app/ScreenWakePolicy.kt`);
const manifest = read(`${androidRoot}/AndroidManifest.xml`);

function kotlinSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return kotlinSources(path);
    return entry.name.endsWith(".kt") ? [read(path)] : [];
  });
}

describe("screen wake lock security boundaries", () => {
  it("never reads or changes authentication, sessions or step-up state", () => {
    for (const source of wakeLockSources.map(code)) {
      expect(source).not.toMatch(/lib\/api|auth-bootstrap|useAuthState|fetch\(|cookie/i);
      expect(source).not.toMatch(/refresh|pinVerified|recent_authentication/i);
    }
  });

  it("holds the lock only while a Grogoni session is open", () => {
    const manager = read(`${wakeLockDir}/wake-lock-manager.ts`);
    expect(manager).toMatch(/this\.enabled &&\s*this\.authenticated &&\s*this\.visible &&/);
    const shell = read("apps/web/src/GrogoniApplication.tsx");
    expect(shell).toContain("useWakeLockAuthentication(session !== null && !isAuthScreen)");
  });

  it("uses only the window flag on Android: no CPU wake lock, no system timeout, no keyguard", () => {
    const sources = [policy, mainActivity].map(code);
    for (const source of sources) {
      expect(source).not.toMatch(/PowerManager|newWakeLock|SCREEN_OFF_TIMEOUT|Settings\.System/);
      expect(source).not.toMatch(/FLAG_DISMISS_KEYGUARD|FLAG_SHOW_WHEN_LOCKED|setShowWhenLocked/);
      expect(source).not.toMatch(/setTurnScreenOn|requestDismissKeyguard/);
    }
    expect(mainActivity).toMatch(
      /if \(keepOn\) window\.addFlags\(flag\) else window\.clearFlags\(flag\)/
    );
    expect(manifest).not.toContain("android.permission.WRITE_SETTINGS");
  });

  it("clears the Android flag on pause before anything else runs", () => {
    expect(mainActivity).toMatch(
      /override fun onPause\(\) \{ applyKeepScreenOn\(screenWake\.onPause\(\)\);/
    );
    expect(mainActivity).toMatch(/applyKeepScreenOn\(screenWake\.onResume\(\)\)/);
    expect(mainActivity).toMatch(/applyKeepScreenOn\(screenWake\.onPageReset\(\)\)/);
  });

  it("keeps the SMS gateway and WhatsApp sidecar independent of the screen", () => {
    const background = [
      ...kotlinSources(`${androidRoot}/java/market/grogoni/app/sms`),
      ...kotlinSources(`${androidRoot}/java/market/grogoni/app/whatsapp`)
    ];
    expect(background.length).toBeGreaterThan(0);
    for (const source of background) {
      expect(source).not.toMatch(/ScreenWakePolicy|FLAG_KEEP_SCREEN_ON|keepScreenOn/);
    }
  });

  it("never fakes activity to stay awake", () => {
    for (const source of wakeLockSources.map(code)) {
      expect(source).not.toMatch(
        /<video|createElement\(["']video|dispatchEvent\(|new (Touch|Pointer|Mouse)Event/
      );
    }
  });
});
