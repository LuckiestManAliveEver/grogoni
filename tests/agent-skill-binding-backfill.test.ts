import { describe, expect, it } from "vitest";
import type { RuntimeModelPrompt, RuntimeModelProvider } from "../packages/shared-types/src";
import { renderRuntimeModelOutputInstructions } from "../packages/tool-core/src/parsers/runtime-proposal-prompting";
import { buildApi } from "../services/api/src/app";
import { createCp2Store, type BusinessAgentProfileSummary } from "../services/api/src/cp2/store";

const marketplaceTools = [
  "catalogue.marketplace.search",
  "catalogue.marketplace.products",
  "catalogue.marketplace.import"
];

function capturingProvider(prompts: RuntimeModelPrompt[]): RuntimeModelProvider {
  return {
    name: "skill-backfill-test",
    async complete(prompt) {
      prompts.push(prompt);
      return {
        provider: "skill-backfill-test",
        status: "available",
        outputText: JSON.stringify({ type: "response", message: "Ready." }),
        durationMs: 1,
        errorCode: null,
        metadata: {}
      };
    }
  };
}

async function createOwnerBusiness(
  app: ReturnType<typeof buildApi>,
  contact: string
): Promise<{ businessId: string; cookie: string }> {
  const signup = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    payload: { method: "phone", contact, pin: "3927" }
  });
  expect(signup.statusCode).toBe(200);
  const cookie = String(signup.headers["set-cookie"]).split(";")[0] ?? "";
  const business = await app.inject({
    method: "POST",
    url: "/businesses",
    headers: { cookie },
    payload: { name: "Legacy shop", language: "en" }
  });
  expect(business.statusCode).toBe(200);
  return { businessId: business.json<{ business: { id: string } }>().business.id, cookie };
}

async function runTurn(
  app: ReturnType<typeof buildApi>,
  businessId: string,
  cookie: string
): Promise<void> {
  const turn = await app.inject({
    method: "POST",
    url: `/businesses/${businessId}/runtime/turns`,
    headers: { cookie },
    // Needs the model: marketplace requests themselves are answered without one.
    payload: { message: "What should I think about before the holidays?" }
  });
  expect(turn.statusCode, turn.body).toBe(200);
}

describe("agent skill bindings saved before a tool shipped", () => {
  it("backfills missing registry tools when a stored legacy profile is loaded", async () => {
    const seedStore = createCp2Store();
    const seedApp = buildApi({ cp2: { store: seedStore } });
    const { businessId, cookie } = await createOwnerBusiness(seedApp, "254700008901");
    // The default profile is only persisted once the owner saves it.
    const seedUrl = `/businesses/${businessId}/agent-profile`;
    const seedProfile = (
      await seedApp.inject({ method: "GET", url: seedUrl, headers: { cookie } })
    ).json<BusinessAgentProfileSummary>();
    const seeded = await seedApp.inject({
      method: "PUT",
      url: seedUrl,
      headers: { cookie },
      payload: { ...seedProfile }
    });
    expect(seeded.statusCode, seeded.body).toBe(200);

    // Simulate a profile persisted before the catalogue.marketplace.* tools existed, with one
    // tool the owner had switched off.
    const snapshot = seedStore.snapshot();
    expect(snapshot.agentProfiles?.some((profile) => profile.businessId === businessId)).toBe(true);
    snapshot.agentProfiles = (snapshot.agentProfiles ?? []).map((profile) =>
      profile.businessId === businessId
        ? {
            ...profile,
            skillBindings: profile.skillBindings
              .filter((binding) => !marketplaceTools.includes(binding.skillId))
              .map((binding) =>
                binding.skillId === "product.delete" ? { ...binding, enabled: false } : binding
              )
          }
        : profile
    );

    const prompts: RuntimeModelPrompt[] = [];
    const store = createCp2Store({ runtimeModelProvider: capturingProvider(prompts) });
    store.hydrateSnapshot(snapshot);
    const app = buildApi({ cp2: { store } });

    const profile = (
      await app.inject({
        method: "GET",
        url: `/businesses/${businessId}/agent-profile`,
        headers: { cookie }
      })
    ).json<BusinessAgentProfileSummary>();
    for (const tool of marketplaceTools) {
      expect(profile.skillBindings.find((binding) => binding.skillId === tool)?.enabled).toBe(true);
    }
    expect(
      profile.skillBindings.find((binding) => binding.skillId === "product.delete")?.enabled
    ).toBe(false);

    await runTurn(app, businessId, cookie);
    const allowedTools = prompts.at(-1)?.allowedTools ?? [];
    expect(allowedTools).toEqual(expect.arrayContaining(marketplaceTools));
    expect(allowedTools).not.toContain("product.delete");
  });

  it("backfills missing registry tools when a client saves an old binding list", async () => {
    const prompts: RuntimeModelPrompt[] = [];
    const app = buildApi({
      cp2: { store: createCp2Store({ runtimeModelProvider: capturingProvider(prompts) }) }
    });
    const { businessId, cookie } = await createOwnerBusiness(app, "254700008902");
    const profileUrl = `/businesses/${businessId}/agent-profile`;
    const profile = (
      await app.inject({ method: "GET", url: profileUrl, headers: { cookie } })
    ).json<BusinessAgentProfileSummary>();

    const saved = await app.inject({
      method: "PUT",
      url: profileUrl,
      headers: { cookie },
      payload: {
        ...profile,
        skillBindings: profile.skillBindings.filter(
          (binding) => !marketplaceTools.includes(binding.skillId)
        )
      }
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const savedSkills = saved
      .json<BusinessAgentProfileSummary>()
      .skillBindings.map((binding) => binding.skillId);
    expect(savedSkills).toEqual(expect.arrayContaining(marketplaceTools));

    await runTurn(app, businessId, cookie);
    expect(prompts.at(-1)?.allowedTools ?? []).toEqual(expect.arrayContaining(marketplaceTools));
  });
});

describe("marketplace prompt guidance", () => {
  it("describes the marketplace workflow only when its search tool is allowed", () => {
    expect(renderRuntimeModelOutputInstructions(["products.list"])).not.toContain(
      "catalogue.marketplace.search"
    );
    const instructions = renderRuntimeModelOutputInstructions([
      "products.list",
      "catalogue.marketplace.search"
    ]);
    expect(instructions).toContain("then catalogue.marketplace.products");
    expect(instructions).toContain(
      "propose catalogue.marketplace.search instead of asking for a shop name or ID"
    );
  });
});
