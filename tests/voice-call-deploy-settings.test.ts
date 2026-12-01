import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  describeVoiceCallRollout,
  readRequiredVoiceCallRollout,
  voiceCallDeploySecrets
} from "../scripts/voice-call-deploy-settings.mjs";
import { readVoiceCallRollout } from "../services/api/src/cp2/voice/voice-rollout";

describe("voice call rollout is a required deployment choice", () => {
  it("refuses to deploy until VOICE_CALL_ROLLOUT is chosen, and says how", () => {
    expect(() => voiceCallDeploySecrets({})).toThrow(/VOICE_CALL_ROLLOUT is required/u);
    expect(() => voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "  " })).toThrow(
      /VOICE_CALL_ROLLOUT=off VOICE_CALL_ACCOUNTS=/u
    );
  });

  it("sends the choice, and test accounts only when given", () => {
    expect(
      voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "OFF", VOICE_CALL_ACCOUNTS: "qa-1, qa-2,qa-1" })
    ).toEqual([
      { name: "VOICE_CALL_ROLLOUT", value: "off" },
      { name: "VOICE_CALL_ACCOUNTS", value: "qa-1,qa-2" }
    ]);
    expect(voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "05%" })).toEqual([
      { name: "VOICE_CALL_ROLLOUT", value: "5%" }
    ]);
    expect(() =>
      voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "on", VOICE_CALL_ACCOUNTS: "a;b" })
    ).toThrow(/VOICE_CALL_ACCOUNTS/u);
  });

  it("logs the choice and how many test accounts, never their ids", () => {
    expect(
      describeVoiceCallRollout(
        voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "off", VOICE_CALL_ACCOUNTS: "qa-1,qa-2" })
      )
    ).toEqual({ voiceCallRollout: "off", voiceCallTestAccounts: 2 });
    expect(describeVoiceCallRollout(voiceCallDeploySecrets({ VOICE_CALL_ROLLOUT: "on" }))).toEqual({
      voiceCallRollout: "on",
      voiceCallTestAccounts: "unchanged"
    });
  });

  it.each(["on", "off", "0%", "5%", "100%", "half", "150%", "-1%", "5", "on%"])(
    "accepts and refuses exactly what the API does: %s",
    (value) => {
      const api = (() => {
        try {
          readVoiceCallRollout({ VOICE_CALL_ROLLOUT: value });
          return true;
        } catch {
          return false;
        }
      })();
      const deploy = (() => {
        try {
          readRequiredVoiceCallRollout({ VOICE_CALL_ROLLOUT: value });
          return true;
        } catch {
          return false;
        }
      })();
      expect(deploy).toBe(api);
    }
  );

  it("the deploy script stops before building or contacting Supabase when it is missing", () => {
    const env = { ...process.env };
    delete env.VOICE_CALL_ROLLOUT;
    const result = spawnSync(process.execPath, ["scripts/deploy-supabase-api.mjs", "--deploy"], {
      env: { ...env, SUPABASE_ACCESS_TOKEN: "sbp_test_not_a_real_token", DATABASE_URL: "" },
      encoding: "utf8",
      timeout: 30_000
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("VOICE_CALL_ROLLOUT is required");
    // Nothing ran before the check: no bundle build, no secrets, no upload.
    expect(result.stdout).not.toContain("build");
    expect(result.stderr).not.toContain("Supabase /");
  });
});
