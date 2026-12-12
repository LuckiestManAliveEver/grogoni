/**
 * The owner's own model key (docs/agents/own-model-key.md): off by default, owner only, never
 * returned, and used for the shop's hosted model only while the owner has it turned on.
 */
import { describe, expect, it } from "vitest";
import {
  createOpenRouterKeyChecker,
  type OwnModelKeyCheck
} from "../services/api/src/inference/openrouter-key-check";
import { withOwnKeyFallback } from "../services/api/src/cp2/domains/own-model-key/fallback";
import {
  ModelRuntimeError,
  type ModelRuntimeAdapter
} from "../services/api/src/inference/model-runtime";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createOpenRouterRuntime } from "../services/api/src/inference/openrouter-runtime";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

const key = "sk-or-v1-0123456789abcdef0123456789abcdefWXYZ";
const spend = {
  limit: 20,
  limitRemaining: 12.5,
  limitReset: "monthly",
  usageDaily: 0.4,
  usageMonthly: 7.5
};
const accepted: OwnModelKeyCheck = { status: "accepted", spend };

describe("own model key", () => {
  it("is off until the owner adds a key and turns it on, and never comes back out", async () => {
    const seen: (string | undefined)[] = [];
    const checked: string[] = [];
    const store = createCp2Store({
      modelRuntimeAdapterResolver: (input) => {
        seen.push(input.ownApiKey);
        return undefined;
      },
      ownModelKeyChecker: async (apiKey) => {
        checked.push(apiKey);
        return accepted;
      }
    });
    const app = buildApi({ cp2: { store } });
    const owner = await createOwner(app);
    const url = `/businesses/${owner.businessId}/own-model-key`;
    const resolve = () => {
      seen.length = 0;
      (
        store as unknown as {
          modelRuntimeAdapterResolver: (input: Record<string, string>) => unknown;
        }
      ).modelRuntimeAdapterResolver({
        modelId: "gpt-6-luna",
        executionTarget: "backend",
        agentId: "agent",
        shopId: owner.businessId
      });
      // The platform adapter is resolved first; the owner's key, when on, second.
      return seen.find((value) => value !== undefined);
    };

    expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
      configured: false,
      enabled: false,
      hint: null
    });
    expect(resolve()).toBeUndefined();

    // Saving a key does not turn it on.
    const saved = await ok<Record<string, unknown>>(app, "PUT", url, owner.cookie, {
      apiKey: key,
      enabled: false
    });
    expect(saved).toMatchObject({ configured: true, enabled: false, hint: "WXYZ", paused: null });
    expect(checked).toEqual([key]);
    expect(JSON.stringify(saved)).not.toContain(key.slice(0, 20));
    expect(resolve()).toBeUndefined();

    // Turning the saved key on checks it again.
    await ok(app, "PUT", url, owner.cookie, { enabled: true });
    expect(checked).toEqual([key, key]);
    expect(resolve()).toBe(key);
    expect(await ok(app, "GET", `${url}/spend`, owner.cookie)).toEqual({
      status: "accepted",
      spend,
      manageUrl: "https://openrouter.ai/settings/keys"
    });

    // Stored sealed; the audit log never holds the key or its hint.
    const snapshot = store.snapshot();
    expect(JSON.stringify(snapshot.ownModelKeys)).not.toContain(key);
    expect(snapshot.ownModelKeys?.[0]?.secret).toMatch(/^v1:/u);
    const audit = JSON.stringify(
      snapshot.auditEvents.filter((event) => event.type.startsWith("own_model_key"))
    );
    expect(audit).not.toContain(key);
    expect(audit).not.toContain("WXYZ");

    // Turning it off needs no check (the third check above was the spend lookup).
    await ok(app, "PUT", url, owner.cookie, { enabled: false });
    expect(checked).toHaveLength(3);
    expect(resolve()).toBeUndefined();
    expect(await ok(app, "DELETE", url, owner.cookie)).toMatchObject({ configured: false });
    const missing = await request<{ code: string }>(app, "PUT", url, owner.cookie, {
      enabled: true
    });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("own_model_key_missing");
    const spaced = await request(app, "PUT", url, owner.cookie, {
      apiKey: "sk-or with spaces in it 1234",
      enabled: true
    });
    expect(spaced.status).toBe(400);
  });

  it("is not saved when OpenRouter refuses it or cannot be reached", async () => {
    let answer: OwnModelKeyCheck = { status: "rejected" };
    const store = createCp2Store({ ownModelKeyChecker: async () => answer });
    const app = buildApi({ cp2: { store } });
    const owner = await createOwner(app);
    const url = `/businesses/${owner.businessId}/own-model-key`;
    const refused = await request<{ code: string }>(app, "PUT", url, owner.cookie, {
      apiKey: key,
      enabled: true
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("own_model_key_rejected");
    answer = { status: "unreachable" };
    const unreachable = await request<{ code: string }>(app, "PUT", url, owner.cookie, {
      apiKey: key,
      enabled: true
    });
    expect(unreachable.status).toBe(503);
    expect(unreachable.body.code).toBe("own_model_key_unchecked");
    expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({ configured: false });
  });

  it("pauses a refused or exhausted key, answers on the platform, and tells the owner", async () => {
    const store = createCp2Store({ ownModelKeyChecker: async () => accepted });
    const app = buildApi({ cp2: { store } });
    const owner = await createOwner(app);
    const url = `/businesses/${owner.businessId}/own-model-key`;
    await ok(app, "PUT", url, owner.cookie, { apiKey: key, enabled: true });

    const result = (text: string, billedTo: "platform" | "owner_key") => ({
      text,
      modelId: "gpt-6-luna",
      provider: "openrouter",
      executionTarget: "backend" as const,
      latencyMs: 1,
      billedTo
    });
    const adapter = (generate: ModelRuntimeAdapter["generate"]): ModelRuntimeAdapter => ({
      provider: "openrouter",
      executionTarget: "backend",
      canRun: async () => ({ available: true, errorCode: null, message: null }),
      healthCheck: async () => {
        throw new Error("unused");
      },
      generate
    });
    const pauses: string[] = [];
    const wrapped = withOwnKeyFallback({
      own: adapter(async () => {
        throw new ModelRuntimeError("PROVIDER_CREDITS_EXHAUSTED", "HTTP 402", false);
      }),
      platform: adapter(async () => result("Karibu!", "platform")),
      pause: (reason) => {
        pauses.push(reason);
        (
          store as unknown as {
            ownModelKeyDomain: { pause: (id: string, reason: string, now: Date) => void };
          }
        ).ownModelKeyDomain.pause(owner.businessId, reason, new Date());
      }
    });
    const context = { agentId: "a", shopId: owner.businessId, modelId: "gpt-6-luna" };
    const prompt = {} as Parameters<ModelRuntimeAdapter["generate"]>[0]["prompt"];
    expect(await wrapped.generate({ context, prompt })).toMatchObject({
      text: "Karibu!",
      billedTo: "platform"
    });
    expect(pauses).toEqual(["out_of_credit"]);
    expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
      enabled: true,
      paused: "out_of_credit"
    });
    const inbox = await ok<{ notifications: { type: string; severity: string }[] }>(
      app,
      "GET",
      `/businesses/${owner.businessId}/notifications`,
      owner.cookie
    );
    expect(inbox.notifications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "own_model_key_paused", severity: "warning" })
      ])
    );

    // A provider outage is not the key's fault: no pause, no fallback.
    const outage = withOwnKeyFallback({
      own: adapter(async () => {
        throw new ModelRuntimeError("PROVIDER_UNAVAILABLE", "HTTP 503", true);
      }),
      platform: adapter(async () => result("unused", "platform")),
      pause: () => pauses.push("unexpected")
    });
    await expect(outage.generate({ context, prompt })).rejects.toThrow("HTTP 503");
    expect(pauses).toEqual(["out_of_credit"]);

    // Saving again (checked) clears the pause.
    expect(await ok(app, "PUT", url, owner.cookie, { enabled: true })).toMatchObject({
      paused: null
    });
  });

  it("is the owner's alone: a manager can neither see nor change it", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwner(app);
    const manager = await signUp(app);
    addMember(store, owner.businessId, manager.userId, "manager");
    const url = `/businesses/${owner.businessId}/own-model-key`;
    for (const [method, body, path] of [
      ["GET", undefined, ""],
      ["GET", undefined, "/spend"],
      ["PUT", { apiKey: key, enabled: true }, ""],
      ["DELETE", undefined, ""]
    ] as const) {
      const response = await request(app, method, `${url}${path}`, manager.cookie, body);
      expect(response.status, method).toBe(403);
    }
  });

  it("serves only the deployment's own hosted models on the owner's key", async () => {
    const runtime = createOpenRouterRuntime({
      OPENROUTER_MODELS: JSON.stringify({ "gpt-6-luna": "openai/gpt-6-luna" })
    });
    const own = runtime.resolve({
      modelId: "gpt-6-luna",
      executionTarget: "backend",
      ownApiKey: key
    });
    // No platform key here, yet the owner's key makes the model runnable for their shop.
    expect(await own!.canRun({ agentId: "a", shopId: "s", modelId: "gpt-6-luna" })).toMatchObject({
      available: true
    });
    expect(
      await runtime
        .resolve({ modelId: "gpt-6-luna", executionTarget: "backend" })!
        .canRun({ agentId: "a", shopId: "s", modelId: "gpt-6-luna" })
    ).toMatchObject({ available: false, errorCode: "CREDENTIAL_MISSING" });
    expect(
      runtime.resolve({ modelId: "anything-else", executionTarget: "backend", ownApiKey: key })
    ).toBeUndefined();
  });

  it("reads OpenRouter's key answer: limit and spend, refusal, or no answer", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const reply = (status: number, body: unknown) =>
      (async (url: URL | RequestInfo, init?: RequestInit) => {
        calls.push({
          url: String(url),
          auth: new Headers(init?.headers).get("authorization")
        });
        return new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" }
        });
      }) as typeof fetch;
    expect(
      await createOpenRouterKeyChecker(
        reply(200, {
          data: {
            limit: 20,
            limit_remaining: 12.5,
            limit_reset: "monthly",
            usage_daily: 0.4,
            usage_monthly: 7.5
          }
        })
      )(key)
    ).toEqual({ status: "accepted", spend });
    expect(calls[0]).toEqual({
      url: "https://openrouter.ai/api/v1/key",
      auth: `Bearer ${key}`
    });
    expect(await createOpenRouterKeyChecker(reply(401, { error: "no" }))(key)).toEqual({
      status: "rejected"
    });
    expect(await createOpenRouterKeyChecker(reply(503, {}))(key)).toEqual({
      status: "unreachable"
    });
    const offline = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await createOpenRouterKeyChecker(offline)(key)).toEqual({ status: "unreachable" });
  });
});
