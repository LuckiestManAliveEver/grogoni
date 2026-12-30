import { describe, expect, it } from "vitest";
import { createCp2Store } from "../services/api/src/cp2/store";
import {
  seedCatalogue,
  seedCatalogueSourceId
} from "../services/api/src/cp2/domains/catalogue-sharing/seed-catalogue";

/** What a seller's assistant does with the marketplace, with no model configured at all. */
function market(options: Parameters<typeof createCp2Store>[0] = {}) {
  const store = createCp2Store(options);
  let phone = 254712400100;
  const shop = (name: string) => {
    const owner = store.signupWithPhonePin({ destination: `+${(phone += 1)}`, pin: "3927" });
    const business = store.createBusiness({
      sessionId: owner.session.id,
      name,
      language: "en"
    }).business;
    const scope = { sessionId: owner.session.id, businessId: business.id };
    return {
      ...scope,
      grogoniId: business.grogoniId,
      stock: (name: string, sellingPrice: number | null, quantity = 5) =>
        store.createProduct({ ...scope, product: { name, unit: "kg", quantity, sellingPrice } }),
      share: () => store.setShopPresence({ ...scope, status: "online", catalogueShareable: true }),
      products: () => store.listProducts(scope),
      say: (message: string, extra: object = {}) =>
        store.createRuntimeTurn({ ...scope, message, ...extra })
    };
  };
  const seller = shop("Duka la Amani");
  const mama = shop("Kwa Mama");
  mama.stock("Kabras Sugar", 170);
  mama.stock("Pishori Rice", 220);
  mama.stock("Secret Spice", 90, 0);
  const baraka = shop("Baraka Stores");
  baraka.stock("Brown Sugar", 160);
  baraka.stock("Hidden Honey", 900, 0);
  const secret = shop("Private Traders");
  secret.stock("Private Sugar", 1);
  store.setShopPresence({
    sessionId: secret.sessionId,
    businessId: secret.businessId,
    status: "private"
  });
  mama.share();
  return { store, seller, mama, baraka, secret };
}

describe("a seller's assistant in the marketplace", () => {
  it("lists the shops, says which can be copied, and never a private one", async () => {
    const { seller } = market();
    seller.stock("Own Sugar", 1);
    for (const message of ["list shops in the marketplace", "What shops are there?"]) {
      const { turn } = await seller.say(message);
      expect(turn.status, turn.response).toBe("completed");
      expect(turn.plan.toolName).toBe("catalogue.marketplace.search");
      expect(turn.model).toBeNull();
      expect(turn.response).toContain("Kwa Mama: 3 products, can be copied");
      expect(turn.response).toMatch(/Baraka Stores: 1 product$/mu);
      expect(turn.response).not.toMatch(/Private|Amani/u);
      expect(turn.response).toContain("The market list has 713 products");
    }
  });

  it("lists and searches what the market sells, never the seller's own stock", async () => {
    const { seller } = market();
    seller.stock("Own Sugar", 1);
    const listed = await seller.say("list products from the marketplace");
    expect(listed.turn.plan.toolName).toBe("catalogue.marketplace.products");
    expect(listed.turn.response).toContain("Kabras Sugar: KES 170, Kwa Mama");
    const found = await seller.say("which shops sell sugar?");
    expect(found.turn.response).toContain("Brown Sugar: KES 160, Baraka Stores");
    expect(found.turn.response).not.toMatch(/Own Sugar|Private|Rice/u);
    const one = await seller.say("what does Baraka Stores sell?");
    expect(one.turn.response).toContain("Brown Sugar");
    expect(one.turn.response).not.toMatch(/Kabras|Hidden Honey/u);
    const none = await seller.say("show products from Nobody shop");
    expect(none.turn.response).toContain('no shop called "');
  });

  it("copies from a shop only after a yes, once each, with nothing in stock", async () => {
    const { seller } = market();
    const asked = await seller.say("copy products from Kwa Mama");
    expect(asked.turn.status).toBe("needs_confirmation");
    expect(asked.turn.response).toBe(
      "Copy 3 products from Kwa Mama: Kabras Sugar, Pishori Rice, Secret Spice. " +
        "Stock starts at zero. Tap Confirm to add them to your shop."
    );
    expect(seller.products()).toHaveLength(0);
    const done = await seller.say("confirm", {
      runtimeSessionId: asked.session.id,
      confirmationToken: asked.turn.plan.confirmationToken!
    });
    expect(done.turn.status, done.turn.response).toBe("completed");
    expect(done.turn.response).toContain("3 products are in your shop: Kabras Sugar");
    expect(seller.products()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Kabras Sugar", quantity: 0, sellingPrice: null })
      ])
    );
    const again = await seller.say("copy sugar from Kwa Mama");
    expect(again.turn.status).toBe("clarifying");
    expect(again.turn.response).toContain("already has everything");
    expect(seller.products()).toHaveLength(3);
  });

  it("copies named products from the market list, and the next ones when asked again", async () => {
    const { seller } = market();
    const asked = await seller.say("nakili sukari kutoka sokoni");
    expect(asked.turn.plan.toolName).toBe("catalogue.marketplace.import");
    const first = await seller.say("copy 2 products from the marketplace dataset");
    expect(first.turn.plan.input).toMatchObject({
      sourceBusinessId: seedCatalogueSourceId,
      // A name the list holds twice is offered once.
      remaining: new Set(seedCatalogue.products.map(({ name }) => name.toLowerCase())).size - 2
    });
    const ids = first.turn.plan.input.productIds as string[];
    expect(ids).toHaveLength(2);
    await seller.say("confirm", {
      runtimeSessionId: first.session.id,
      confirmationToken: first.turn.plan.confirmationToken!
    });
    expect(seller.products()).toHaveLength(2);
    const next = await seller.say("copy 2 products from the marketplace dataset");
    expect(next.turn.plan.input.productIds).not.toEqual(expect.arrayContaining([ids[0]]));
    const named = await seller.say("copy sugar and rice from the market list");
    const names = (named.turn.plan.input.productNames as string[]).join("\n").toLowerCase();
    expect(names).toContain("sugar");
    expect(names).toContain("rice");
  });

  it("does not copy from a shop that does not share, and says what to do instead", async () => {
    const { seller, secret, baraka } = market();
    const refused = await seller.say("copy products from Baraka Stores");
    expect(refused.turn.status).toBe("clarifying");
    expect(refused.turn.response).toContain("does not share its stock list yet");
    const hidden = await seller.say("copy products from Private Traders");
    expect(hidden.turn.response).toContain("no shop called");
    expect(refused.turn.plan.confirmationToken).toBeNull();
    for (const source of [secret, baraka])
      await expect(
        market().store.duplicateCatalogueProducts({
          sessionId: seller.sessionId,
          viewerBusinessId: seller.businessId,
          sourceBusinessId: source.businessId,
          productIds: ["x"]
        })
      ).rejects.toThrow();
  });

  it("answers in Kiswahili when asked in Kiswahili", async () => {
    const { seller } = market();
    const { turn } = await seller.say("nionyeshe maduka sokoni");
    expect(turn.response).toContain("Maduka sokoni: 2.");
    const copy = await seller.say("nakili bidhaa kutoka duka la Kwa Mama");
    expect(copy.turn.response).toContain("Ninakili bidhaa 3 kutoka Kwa Mama");
  });

  it("does nothing with a marketplace tool the owner turned off", async () => {
    const { store, seller, mama } = market();
    const scope = { sessionId: seller.sessionId, businessId: seller.businessId };
    const profile = store.getAgentProfile(scope);
    store.updateAgentProfile({
      ...scope,
      profile: {
        ...profile,
        skillBindings: profile.skillBindings.map((binding) =>
          binding.skillId.startsWith("catalogue.marketplace.")
            ? { ...binding, enabled: false }
            : binding
        )
      }
    } as never);
    for (const message of ["list shops in the marketplace", "copy products from Kwa Mama"]) {
      const { turn } = await seller.say(message);
      expect(turn.status, turn.response).not.toBe("completed");
      expect(turn.plan.confirmationToken).toBeNull();
      expect(turn.response).not.toContain("Kabras");
    }
    expect(mama.products()).toHaveLength(3);
    expect(seller.products()).toHaveLength(0);
  });

  it("needs no model, even where the shop's agent has none that works yet", async () => {
    const { seller } = market({
      modelRuntimeAdapterResolver: (() => {
        throw new Error("No model may be called for a marketplace request.");
      }) as never
    });
    await expect(seller.say("Write me a poem")).rejects.toThrow(/model/iu);
    const listed = await seller.say("list shops in the marketplace");
    expect(listed.turn.response).toContain("Kwa Mama");
    const asked = await seller.say("copy products from Kwa Mama");
    expect(asked.turn.status).toBe("needs_confirmation");
  });
});
