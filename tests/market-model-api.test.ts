import { describe, expect, it } from "vitest";

import type { RuntimeModelPrompt, RuntimeModelProvider } from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import {
  marketGenerationsPerWindow,
  marketInstructions,
  marketPromptMaxCharacters,
  parseMarketJson
} from "../services/api/src/cp2/domains/market/shared";
import { createCp2Store } from "../services/api/src/cp2/store";

function fakeModel(outputText: string | null, status: "available" | "unavailable" = "available") {
  const prompts: RuntimeModelPrompt[] = [];
  const provider: RuntimeModelProvider = {
    name: "openrouter",
    complete: async (prompt) => {
      prompts.push(prompt);
      return {
        provider: "openrouter",
        status,
        outputText,
        durationMs: 1,
        errorCode: null,
        metadata: {}
      };
    }
  };
  return { provider, prompts };
}

async function signedIn(app: ReturnType<typeof buildApi>, phone: string) {
  const signup = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ method: "phone", contact: phone, pin: "3927" })
  });
  expect(signup.statusCode, signup.body).toBe(200);
  const header = signup.headers["set-cookie"];
  return String(Array.isArray(header) ? header[0] : header).split(";")[0] ?? "";
}

function generate(app: ReturnType<typeof buildApi>, body: unknown, cookie?: string) {
  return app.inject({
    method: "POST",
    url: "/v1/market/generate",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    payload: JSON.stringify(body)
  });
}

describe("POST /v1/market/generate", () => {
  it("answers a signed-in caller with the model's JSON, under the purpose's own instructions", async () => {
    const model = fakeModel('Here it is: {"name":"Tea hills","sky":{"time":"dawn"}}');
    const app = buildApi({
      cp2: { store: createCp2Store({ runtimeModelProvider: model.provider }) }
    });
    const cookie = await signedIn(app, "254700009401");
    const response = await generate(app, { purpose: "world", prompt: "Design tea hills" }, cookie);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ json: { name: "Tea hills", sky: { time: "dawn" } } });
    expect(model.prompts[0]).toMatchObject({
      agentInstructions: marketInstructions.world,
      message: "Design tea hills",
      allowedTools: []
    });
    await app.close();
  });

  it("reads a shopkeeper's stock line under the stock clerk's own instructions", async () => {
    const model = fakeModel('{"name":"Kabras Sugar","size":"2 kg","quantity":12,"price":340}');
    const app = buildApi({
      cp2: { store: createCp2Store({ runtimeModelProvider: model.provider }) }
    });
    const cookie = await signedIn(app, "254700009409");
    const said = "You are the stock clerk of a shop. Nina Kabras sukari kumi na mbili";
    const response = await generate(app, { purpose: "keeper", prompt: said }, cookie);
    expect(response.statusCode, response.body).toBe(200);
    expect(model.prompts[0]).toMatchObject({ agentInstructions: marketInstructions.keeper });
    expect(marketInstructions.keeper).toContain("anything they did not say is null");
    await app.close();
  });

  it("needs a signed-in caller, a known purpose and a bounded request", async () => {
    const model = fakeModel("{}");
    const app = buildApi({
      cp2: { store: createCp2Store({ runtimeModelProvider: model.provider }) }
    });
    expect((await generate(app, { purpose: "world", prompt: "x" })).statusCode).toBe(401);
    const cookie = await signedIn(app, "254700009402");
    const unknown = await generate(app, { purpose: "anything", prompt: "x" }, cookie);
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ code: "market_purpose_invalid" });
    const long = "x".repeat(marketPromptMaxCharacters + 1);
    const tooLong = await generate(app, { purpose: "host", prompt: long }, cookie);
    expect(tooLong.statusCode).toBe(413);
    expect(model.prompts).toHaveLength(0);
    await app.close();
  });

  it("says so when the model does not answer or answers with something other than an object", async () => {
    const silent = fakeModel(null, "unavailable");
    const app = buildApi({
      cp2: { store: createCp2Store({ runtimeModelProvider: silent.provider }) }
    });
    const cookie = await signedIn(app, "254700009403");
    const failed = await generate(app, { purpose: "shop", prompt: "x" }, cookie);
    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toMatchObject({ code: "market_generation_failed" });
    await app.close();

    expect(() => parseMarketJson("no json here")).toThrow("did not return JSON");
    expect(() => parseMarketJson("[1,2]")).toThrow();
    expect(parseMarketJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("limits how often one account asks", async () => {
    const model = fakeModel('{"ok":true}');
    const store = createCp2Store({ runtimeModelProvider: model.provider });
    const app = buildApi({ cp2: { store } });
    const cookie = await signedIn(app, "254700009404");
    for (let i = 0; i < marketGenerationsPerWindow; i += 1) {
      await store.generateMarketJson({
        sessionId: cookie.split("=")[1] ?? null,
        purpose: "host",
        prompt: "x"
      });
    }
    const limited = await generate(app, { purpose: "host", prompt: "x" }, cookie);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: "market_generation_limited" });
    await app.close();
  });
});
