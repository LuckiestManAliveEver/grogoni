/**
 * The owner's own model key (docs/agents/own-model-key.md): off by default, owner only, never
 * returned, and used for the shop's hosted model only while the owner has it turned on.
 */
import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createOpenRouterRuntime } from "../services/api/src/inference/openrouter-runtime";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

const key = "sk-or-v1-0123456789abcdef0123456789abcdefWXYZ";

describe("own model key", () => {
  it("is off until the owner adds a key and turns it on, and never comes back out", async () => {
    const seen: (string | undefined)[] = [];
    const store = createCp2Store({
      modelRuntimeAdapterResolver: (input) => {
        seen.push(input.ownApiKey);
        return undefined;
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
      return seen[0];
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
    expect(saved).toMatchObject({ configured: true, enabled: false, hint: "WXYZ" });
    expect(JSON.stringify(saved)).not.toContain(key.slice(0, 20));
    expect(resolve()).toBeUndefined();

    await ok(app, "PUT", url, owner.cookie, { enabled: true });
    expect(resolve()).toBe(key);

    // Stored sealed; the audit log never holds the key or its hint.
    const snapshot = store.snapshot();
    expect(JSON.stringify(snapshot.ownModelKeys)).not.toContain(key);
    expect(snapshot.ownModelKeys?.[0]?.secret).toMatch(/^v1:/u);
    const audit = JSON.stringify(
      snapshot.auditEvents.filter((event) => event.type.startsWith("own_model_key"))
    );
    expect(audit).not.toContain(key);
    expect(audit).not.toContain("WXYZ");

    await ok(app, "PUT", url, owner.cookie, { enabled: false });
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

  it("is the owner's alone: a manager can neither see nor change it", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwner(app);
    const manager = await signUp(app);
    addMember(store, owner.businessId, manager.userId, "manager");
    const url = `/businesses/${owner.businessId}/own-model-key`;
    for (const [method, body] of [
      ["GET", undefined],
      ["PUT", { apiKey: key, enabled: true }],
      ["DELETE", undefined]
    ] as const) {
      const response = await request(app, method, url, manager.cookie, body);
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
});
