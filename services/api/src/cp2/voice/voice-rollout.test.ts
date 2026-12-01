import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { Cp2Store } from "../store.js";
import { readVoiceCallRollout, voiceCallBucket, voiceCallsEnabledFor } from "./voice-rollout.js";
import { registerVoiceRoutes, voiceStatusPath } from "./voice-routes.js";
import type { VoiceServices } from "./voice-speech.js";

describe("voice call rollout", () => {
  it("defaults to everyone (today's behaviour), and off means no one", () => {
    expect(voiceCallsEnabledFor(readVoiceCallRollout({}), "a")).toBe(true);
    expect(voiceCallsEnabledFor(readVoiceCallRollout({ VOICE_CALL_ROLLOUT: "on" }), "a")).toBe(
      true
    );
    const off = readVoiceCallRollout({ VOICE_CALL_ROLLOUT: "off", VOICE_CALL_ACCOUNTS: "a" });
    expect(voiceCallsEnabledFor(off, "a")).toBe(false); // the kill switch beats the allowlist
  });

  it("a percentage is a stable cohort that only grows as the percentage rises", () => {
    const accounts = Array.from({ length: 2_000 }, (_, index) => `account-${index}`);
    const inCohort = (percent: number) =>
      new Set(
        accounts.filter((id) =>
          voiceCallsEnabledFor(readVoiceCallRollout({ VOICE_CALL_ROLLOUT: `${percent}%` }), id)
        )
      );
    const five = inCohort(5);
    const twenty = inCohort(20);
    expect(five.size / accounts.length).toBeGreaterThan(0.03);
    expect(five.size / accounts.length).toBeLessThan(0.07);
    expect([...five].every((id) => twenty.has(id))).toBe(true);
    expect(inCohort(0).size).toBe(0);
    expect(inCohort(100).size).toBe(accounts.length);
    expect(voiceCallBucket("account-7")).toBe(voiceCallBucket("account-7"));
  });

  it("test accounts are always in, whatever the percentage", () => {
    const rollout = readVoiceCallRollout({
      VOICE_CALL_ROLLOUT: "0%",
      VOICE_CALL_ACCOUNTS: "qa-1, qa-2"
    });
    expect(voiceCallsEnabledFor(rollout, "qa-2")).toBe(true);
    expect(voiceCallsEnabledFor(rollout, "someone")).toBe(false);
  });

  it("refuses settings it cannot read, so a typo never silently means everyone", () => {
    expect(() => readVoiceCallRollout({ VOICE_CALL_ROLLOUT: "half" })).toThrow(
      "VOICE_CALL_ROLLOUT"
    );
    expect(() => readVoiceCallRollout({ VOICE_CALL_ROLLOUT: "150%" })).toThrow(
      "VOICE_CALL_ROLLOUT"
    );
    expect(() => readVoiceCallRollout({ VOICE_CALL_ACCOUNTS: "a;b" })).toThrow(
      "VOICE_CALL_ACCOUNTS"
    );
  });

  it("POST /v1/voice/status answers per account, needs a session, and is never cached", async () => {
    const app = Fastify();
    const services: VoiceServices = {
      transcriber: async () => ({ text: "", model: "m" })
    };
    registerVoiceRoutes(app, {
      store: {
        getSession: (id: string | undefined) => (id ? { account: { id } } : null)
      } as unknown as Cp2Store,
      services: () => services,
      callRollout: readVoiceCallRollout({ VOICE_CALL_ROLLOUT: "0%", VOICE_CALL_ACCOUNTS: "qa-1" })
    });
    await app.ready();
    try {
      const ask = (session?: string) =>
        app.inject({
          method: "POST",
          url: voiceStatusPath,
          ...(session ? { headers: { cookie: `grogoni_session=${session}` } } : {}),
          payload: {}
        });
      const tester = await ask("qa-1");
      expect(tester.statusCode).toBe(200);
      expect(tester.headers["cache-control"]).toBe("no-store");
      expect(tester.json()).toEqual({ calls: true, transcription: true, speech: false });
      expect((await ask("someone-else")).json().calls).toBe(false);
      expect((await ask()).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
