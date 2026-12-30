// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  parseRuntimeHashtagInvocation,
  runtimeHashtagCapabilities
} from "../packages/tool-core/src";
import type { ChatMessage } from "../apps/web/src/app-shell";
import { ApiRequestError } from "../apps/web/src/lib/api";
import {
  completeShopTag,
  findTaggedShops,
  isShopTagged,
  readShopTag,
  shopHandle,
  shopTagChoices,
  shopTagQuery
} from "../apps/web/src/shop-tags";
import { storefrontSessions } from "../apps/web/src/storefront-sessions";

const postJson = vi.hoisted(() => vi.fn());
vi.mock("../apps/web/src/api-helpers", () => ({ postJson, getJson: vi.fn() }));
vi.mock("../apps/web/src/storefront-visitor", () => ({ readStorefrontVisitorId: () => "v-1" }));
const { askTaggedShop, runAnsweredTurn } = await import("../apps/web/src/shop-tag-turn");

const mama = { agentId: "grogoni.mama1", grogoniId: "grogoni.mama1", businessName: "Mama Mboga" };
const other = { ...mama, agentId: "grogoni.mama2", grogoniId: "grogoni.mama2", place: "Thika" };

describe("reading a shop's tag", () => {
  it("takes a leading tag off and reads any other as the shop's name", () => {
    const leading = readShopTag("@Mama_Mboga, do you have unga?");
    expect(leading).toMatchObject({ handle: "mama_mboga", leading: true });
    expect(leading!.words("Mama Mboga")).toBe("do you have unga?");
    const inside = readShopTag("ask @mama_mboga. Is unga there?");
    expect(inside).toMatchObject({ handle: "mama_mboga", leading: false });
    expect(inside!.words("Mama Mboga")).toBe("ask Mama Mboga. Is unga there?");
  });

  it("does not read an email address or a lone @ as a tag", () => {
    expect(readShopTag("write to jane@duka.co.ke")).toBeNull();
    expect(readShopTag("5 @ 100")).toBeNull();
  });

  it("follows what is typed and completes it", () => {
    expect(shopTagQuery("hello @mam")).toBe("mam");
    expect(shopTagQuery("jane@mam")).toBeNull();
    expect(shopTagQuery("@mama ")).toBeNull();
    expect(completeShopTag("hello @mam", "mama_mboga")).toBe("hello @mama_mboga ");
  });

  it("names a shop by its name or Grogoni ID", () => {
    expect(shopHandle(" Jane's Café & Co. ")).toBe("jane_s_café_co");
    const shop = { name: "Mama Mboga", grogoniId: "grogoni.mama1" };
    expect(isShopTagged(shop, "mama_mboga")).toBe(true);
    expect(isShopTagged(shop, readShopTag("@grogoni.mama1 hi")!.handle)).toBe(true);
    expect(isShopTagged(shop, "mama")).toBe(false);
  });

  it("tells shops with one name apart by their IDs", async () => {
    expect(shopTagChoices([mama, other]).map((choice) => choice.handle)).toEqual([
      "mama1",
      "mama2"
    ]);
    const get = vi.fn().mockResolvedValue({
      storefronts: [mama, other, { ...mama, grogoniId: "grogoni.x", businessName: "Mama" }]
    });
    expect(await findTaggedShops(get, "mama_mboga")).toEqual([mama, other]);
    expect(get.mock.calls[0]![0]).toBe("/public/storefronts?limit=50&search=mboga");
    expect(await findTaggedShops(get, "mama2")).toEqual([other]);
  });
});

describe("asking a tagged shop", () => {
  beforeEach(() => storefrontSessions.clear());
  afterEach(() => postJson.mockReset());

  it("sends only the words, and opens a new session when the old one was ended", async () => {
    storefrontSessions.set(mama.agentId, Promise.resolve("old"));
    postJson
      .mockRejectedValueOnce(new ApiRequestError(401, "ended"))
      .mockResolvedValueOnce({ capabilityToken: "new" })
      .mockResolvedValueOnce({ agentReply: { body: "Yes, 200 a bag." } });
    expect(await askTaggedShop([mama], "unga?")).toBe("Mama Mboga: Yes, 200 a bag.");
    expect(postJson.mock.calls.at(-1)!.slice(0, 2)).toEqual([
      "/public/storefronts/grogoni.mama1/messages",
      { capabilityToken: "new", body: "unga?", attachmentNames: [] }
    ]);
  });

  it("never runs a tool in another shop, nor guesses between two shops", async () => {
    expect(await askTaggedShop([mama], "/products.list")).toContain("only in your own shop");
    expect(await askTaggedShop([mama, other], "unga?")).toContain("@mama1, @mama2 (Thika)");
    expect(await askTaggedShop([], "unga?")).toContain("could not find");
    expect(postJson).not.toHaveBeenCalled();
  });

  it("gives the words back when the message was not saved, and asks nobody", async () => {
    postJson.mockRejectedValueOnce(new Error("offline"));
    let messages: ChatMessage[] = [];
    const onUnsent = vi.fn();
    const answer = vi.fn();
    await runAnsweredTurn({
      conversationId: "c-1",
      bubble: { id: "message-1", author: "merchant", body: "@mama_mboga unga?" },
      answer,
      setChatMessages: (update) => {
        messages = typeof update === "function" ? update(messages) : update;
      },
      setStatusMessage: vi.fn(),
      onUnsent
    });
    expect(messages).toEqual([]);
    expect(onUnsent).toHaveBeenCalledOnce();
    expect(answer).not.toHaveBeenCalled();
  });
});

describe("a tool's name", () => {
  it("is read with underscores for its dots, and no two tools share a spelling", () => {
    expect(parseRuntimeHashtagInvocation("/products_list sugar")).toMatchObject({
      toolName: "products.list",
      proposal: { input: { query: "sugar" }, validation: { ok: true } }
    });
    expect(parseRuntimeHashtagInvocation("/my_notes are here")).toBeNull();
    const spellings = runtimeHashtagCapabilities.map((item) => item.toolName.replaceAll(".", "_"));
    expect(new Set(spellings).size).toBe(spellings.length);
  });
});
