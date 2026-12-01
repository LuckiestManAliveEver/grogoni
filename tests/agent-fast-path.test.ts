import { describe, expect, it } from "vitest";
import type {
  RuntimeModelCompletionResult,
  RuntimeModelPrompt
} from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import { classifyFastPath } from "../services/api/src/cp2/domains/agent-runtime/fast-path";
import { createLocalDefaultCp2Store as createCp2Store } from "./fixtures/local-default-store";
import { activateGenericGlobalDefaultModel } from "./fixtures/native-runtime-test-helpers";

/**
 * The conversational fast path (docs/performance/fast-path.md): small talk reaches the model with
 * no tools and no retrieved records; anything else keeps the full turn.
 */

describe("fast path classifier", () => {
  it.each([
    ["hello", "greeting"],
    ["Hi there!", "greeting"],
    ["Habari yako?", "greeting"],
    ["mambo vipi", "greeting"],
    ["Niaje bro", "greeting"],
    ["good morning, how are you?", "greeting"],
    ["How are you doing?", "wellbeing"],
    ["uko aje", "wellbeing"],
    ["Thanks!", "thanks"],
    ["Asante sana 🙏", "thanks"],
    ["thank you very much", "thanks"],
    ["asante, kwaheri", "thanks"],
    ["Bye", "farewell"],
    ["usiku mwema", "farewell"]
  ])("treats %j as small talk (%s)", (message, kind) => {
    expect(classifyFastPath(message)).toBe(kind);
  });

  it.each([
    // A greeting with a request is a request.
    "hi, do you have sugar?",
    "hello how much is unga",
    "thanks, send the invoice",
    // These can answer a pending confirmation: never the fast path.
    "yes",
    "ok",
    "okay",
    "sawa",
    "ndio",
    "no",
    "confirm",
    "cancel",
    // Numbers are quantities, prices or phone numbers.
    "hi 2",
    "asante 500",
    // Other content, and nothing at all.
    "sugar",
    "",
    "   ",
    "hello ".repeat(15)
  ])("keeps %j on the full path", (message) => {
    expect(classifyFastPath(message)).toBeNull();
  });
});

describe("fast path in an agent turn", () => {
  async function setup() {
    const prompts: RuntimeModelPrompt[] = [];
    const store = createCp2Store({
      runtimeModelProvider: {
        name: "test",
        complete: async (prompt: RuntimeModelPrompt): Promise<RuntimeModelCompletionResult> => {
          prompts.push(prompt);
          return {
            provider: "test",
            status: "available",
            outputText: JSON.stringify({ type: "response", message: "Karibu!" }),
            durationMs: 1,
            errorCode: null,
            metadata: {}
          };
        }
      }
    });
    activateGenericGlobalDefaultModel(store, new Date().toISOString());
    const app = buildApi({ cp2: { store } });
    const signup = await app.inject({
      method: "POST",
      url: "/auth/pin/signup",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ method: "phone", contact: "254700000081", pin: "3927" })
    });
    const header = signup.headers["set-cookie"];
    const cookie = (Array.isArray(header) ? header[0] : header)!.split(";")[0]!;
    const created = await app.inject({
      method: "POST",
      url: "/businesses",
      headers: { cookie, "content-type": "application/json" },
      payload: JSON.stringify({ name: "Fast Path Shop", language: "en" })
    });
    const businessId = created.json<{ business: { id: string } }>().business.id;
    const turn = async (message: string) => {
      const response = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/turns`,
        headers: { cookie, "content-type": "application/json" },
        payload: JSON.stringify({ message })
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<{
        turn: { telemetry: { state: string; metadata: Record<string, unknown> }[] };
      }>().turn;
    };
    return { app, prompts, turn };
  }

  it("offers small talk no tools and no records, and a request the shop's tools", async () => {
    const { app, prompts, turn } = await setup();
    try {
      const greeted = await turn("Habari yako?");
      expect(prompts).toHaveLength(1);
      expect(prompts[0]!.allowedTools).toEqual([]);
      expect(prompts[0]!.retrievedContext ?? []).toEqual([]);
      // The shop's own instructions still shape the reply.
      expect(prompts[0]!.agentInstructions ?? "").not.toBe("");
      const routed = greeted.telemetry?.find((event) => event.state === "intent.routed");
      expect(routed?.metadata).toMatchObject({ executionPath: "fast", fastPathKind: "greeting" });

      const asked = await turn("Habari, una sukari ngapi kwa stock?");
      expect(prompts).toHaveLength(2);
      expect(prompts[1]!.allowedTools.length).toBeGreaterThan(10);
      expect(
        asked.telemetry?.find((event) => event.state === "intent.routed")?.metadata
      ).toMatchObject({ executionPath: "full", fastPathKind: null });
    } finally {
      await app.close();
    }
  });

  it("sends small talk a much smaller prompt than a request", async () => {
    const { app, prompts, turn } = await setup();
    try {
      await turn("thanks");
      await turn("show me my products please");
      const { buildInferenceInstructions } =
        await import("../services/api/src/inference/model-runtime");
      const fast = buildInferenceInstructions(prompts[0]!).length;
      const full = buildInferenceInstructions(prompts[1]!).length;
      // Measured 2026-12-01: about 3,000 against about 10,300 characters with the default tools.
      expect(fast).toBeLessThan(full / 2);
    } finally {
      await app.close();
    }
  });
});
