import type { PublicStorefrontSummary } from "./grogoni-application-shared";

/*
 * Tagging a shop in chat: "@mama_mboga do you have unga?" (docs/frontend/my-assistant.md). A shop's
 * tag is its name with every run of spaces and signs as one "_", or its Grogoni ID.
 */

export type TaggableShop = Pick<PublicStorefrontSummary, "agentId" | "grogoniId" | "businessName"> &
  Partial<Pick<PublicStorefrontSummary, "place">>;

export interface ShopTag {
  handle: string;
  /** The message starts with the tag, so it is addressed to that shop. */
  leading: boolean;
  /** The words for the shop: a leading tag is taken off, any other reads as the shop's name. */
  words: (shopName: string) => string;
}

export function shopHandle(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/gu, "");
}

const idHandle = (grogoniId: string) => shopHandle(grogoniId.replace(/^grogoni\./iu, ""));

export function isShopTagged(shop: { name: string; grogoniId: string }, handle: string): boolean {
  return handle === shopHandle(shop.name) || handle === idHandle(shop.grogoniId);
}

/** The first tag in a message. An email address is not one: a tag follows a space or nothing. */
export function readShopTag(message: string): ShopTag | null {
  const text = message.trim();
  const match = /(^|\s)@([\p{L}\p{N}][\p{L}\p{N}_.-]*)/u.exec(text);
  if (match === null) return null;
  const start = match.index + match[1]!.length;
  const typed = match[2]!.replace(/[_.-]+$/u, "");
  const before = text.slice(0, start);
  const after = text.slice(start + 1 + typed.length);
  const leading = start === 0;
  return {
    handle: shopHandle(typed.replace(/^grogoni\./iu, "")),
    leading,
    words: (shopName) =>
      leading ? after.replace(/^[\s,:.-]+/u, "").trim() : `${before}${shopName}${after}`
  };
}

/**
 * Whether a tagged message goes to that shop. In a shop only one that starts with the tag does: a
 * tag inside a sentence ("Sold 5 bags to @mama_mboga") is the shop's own business and stays there.
 */
export function asksOtherShop(tag: ShopTag | null, inShop: boolean): boolean {
  return tag !== null && (tag.leading || !inShop);
}

/** What has been typed of a tag at the end of the draft; null when no tag is being typed. */
export function shopTagQuery(draft: string): string | null {
  return /(?:^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(draft)?.[1] ?? null;
}

export function completeShopTag(draft: string, handle: string): string {
  return draft.replace(/@[\p{L}\p{N}_.-]*$/u, () => `@${handle} `);
}

/** Each shop's tag; shops that share a name are told apart by their Grogoni IDs (an ID wins over a name). */
export function shopTagChoices(
  shops: readonly TaggableShop[]
): Array<{ handle: string; shop: TaggableShop }> {
  const names = shops.map((shop) => shopHandle(shop.businessName));
  return shops.map((shop, index) => {
    const name = names[index]!;
    const shared =
      name === "" ||
      shops.some(
        (other, at) => at !== index && (names[at] === name || idHandle(other.grogoniId) === name)
      );
    return { handle: shared ? idHandle(shop.grogoniId) : name, shop };
  });
}

type GetJson = <T>(path: string) => Promise<T>;

/** Public shops for what is typed after "@". The directory matches one part of a name at a time. */
export async function searchShopTags(get: GetJson, query: string): Promise<TaggableShop[]> {
  const wanted = shopHandle(query);
  const longest = wanted.split("_").reduce((a, b) => (b.length > a.length ? b : a), "");
  const { storefronts } = await get<{ storefronts: TaggableShop[] }>(
    `/public/storefronts?limit=50&search=${encodeURIComponent(longest)}`
  );
  // The directory also matches goods; a tag names the shop.
  return storefronts.filter(
    (shop) =>
      shopHandle(shop.businessName).includes(wanted) || idHandle(shop.grogoniId).includes(wanted)
  );
}

export async function findTaggedShops(get: GetJson, handle: string): Promise<TaggableShop[]> {
  const shops = await searchShopTags(get, handle);
  const byId = shops.filter((shop) => idHandle(shop.grogoniId) === handle);
  return byId.length > 0 ? byId : shops.filter((shop) => shopHandle(shop.businessName) === handle);
}
