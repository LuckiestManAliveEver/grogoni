import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Phase 8 security verification: the browser never holds a speech provider's credentials or
 * calls a provider directly. Speech goes through the API (/v1/voice/*), which holds the key
 * server-side. Scans every web source file, so a regression fails CI rather than a review.
 */
function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return /\.(tsx?|jsx?|html|json)$/u.test(name) ? [path] : [];
  });
}

describe("voice: provider credentials stay on the server", () => {
  const web = files("apps/web/src").map((path) => ({ path, text: readFileSync(path, "utf8") }));

  it("no web file names the provider's endpoint, key variable or a key-shaped string", () => {
    const offending = web.filter(
      ({ text }) =>
        /openrouter\.ai/iu.test(text) ||
        /OPENROUTER_API_KEY/u.test(text) ||
        /sk-or-[A-Za-z0-9]/u.test(text)
    );
    expect(offending.map(({ path }) => path)).toEqual([]);
  });

  it("speech in the app only ever goes to the API's own voice routes", () => {
    const voiceCalls = web
      .filter(({ path }) => path.includes("messaging/voice") || path.includes("conversation-voice"))
      .flatMap(({ text }) =>
        [...text.matchAll(/["'`](\/[a-z0-9/_-]*voice[a-z0-9/_-]*)["'`]/giu)].map(
          (match) => match[1]!
        )
      );
    expect(voiceCalls).toEqual(expect.arrayContaining(["/v1/voice/transcribe", "/v1/voice/speak"]));
    expect(
      voiceCalls.filter((path) => !path.startsWith("/v1/voice/") && path !== "/voice-vad/")
    ).toEqual([]);
  });
});
