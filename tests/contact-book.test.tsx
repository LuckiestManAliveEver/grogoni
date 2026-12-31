// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationInboxItem } from "@grogoni/shared-types";

// One contact book (docs/frontend/soko-design-system.md, "Contacts"): people, businesses and
// helpers in one A-Z list built from what the chat list already holds.

const { buildContactBook, contactLetter, filterContacts } =
  await import("../apps/web/src/contact-book");
const { ContactBook } = await import("../apps/web/src/ContactBook");
const { merchantCopy } = await import("../apps/web/src/merchant-copy");

function conversation(overrides: Partial<ConversationInboxItem>): ConversationInboxItem {
  return {
    id: "c1",
    title: "Otieno",
    conversationType: "DIRECT",
    kind: "personal",
    activeShopId: null,
    hasHumanRecipient: true,
    helpTopic: undefined,
    ...overrides
  } as unknown as ConversationInboxItem;
}

const conversations = [
  conversation({ id: "otieno", title: "Otieno" }),
  conversation({
    id: "kariuki",
    title: "Kariuki Wholesale",
    conversationType: "BUSINESS",
    activeShopId: "shop-kariuki"
  }),
  // A customer writing to the seller's own shop is a person, not a business.
  conversation({
    id: "wanjiru",
    title: "Mama Wanjiru",
    conversationType: "BUSINESS",
    activeShopId: "own-shop"
  }),
  conversation({ id: "session", title: "Restock maize", hasHumanRecipient: false }),
  conversation({ id: "help", title: "Help", helpTopic: "home" } as never)
];

const book = buildContactBook({
  conversations,
  phonebook: [
    { name: "otieno", phone: "+254711000000" },
    { name: "Achieng", phone: "+254722000000" },
    { name: "1st Choice Hardware", phone: "+254733000000" },
    { name: "No Number" }
  ] as never,
  ownBusinessId: "own-shop",
  titleOf: (item) => item.title ?? ""
});

describe("contact book", () => {
  it("files people, businesses and helpers A-Z with # last", () => {
    expect(book.map((entry) => [entry.name, entry.kind])).toEqual([
      ["Achieng", "person"],
      ["Daftari", "helper"],
      ["Kariuki Wholesale", "business"],
      ["Mama Wanjiru", "person"],
      ["Msemaji", "helper"],
      ["Otieno", "person"],
      ["Stoo", "helper"],
      ["1st Choice Hardware", "person"]
    ]);
    expect(book.at(-1)?.letter).toBe("#");
    expect(contactLetter("Ébène")).toBe("E");
  });

  it("opens existing chats, starts new ones from the phone, and never lists agent sessions", () => {
    const byName = (name: string) => book.find((entry) => entry.name === name)!;
    expect(byName("Otieno").action).toEqual({ type: "conversation", conversationId: "otieno" });
    expect(byName("Achieng").action).toEqual({
      type: "phonebook",
      recipient: "+254722000000",
      name: "Achieng"
    });
    expect(byName("Kariuki Wholesale").shopId).toBe("shop-kariuki");
    expect(book.some((entry) => entry.name === "Restock maize" || entry.name === "Help")).toBe(
      false
    );
    // The saved "otieno" duplicates the chat; a contact with no number cannot be reached.
    expect(book.filter((entry) => entry.name.toLowerCase() === "otieno")).toHaveLength(1);
    expect(book.some((entry) => entry.name === "No Number")).toBe(false);
  });

  it("filters by kind and by name", () => {
    expect(filterContacts(book, "helper", "").map((entry) => entry.name)).toEqual([
      "Daftari",
      "Msemaji",
      "Stoo"
    ]);
    expect(filterContacts(book, "all", "kari").map((entry) => entry.name)).toEqual([
      "Kariuki Wholesale"
    ]);
  });
});

describe("contact book screen", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("groups by letter, filters, and opens the tapped contact", () => {
    const onOpen = vi.fn();
    act(() =>
      root.render(
        <ContactBook
          entries={book}
          copy={merchantCopy("sw")}
          language="sw"
          onOpen={onOpen}
          onBack={vi.fn()}
        />
      )
    );
    expect(host.textContent).toContain("Watu wako, maduka na wasaidizi · 8");
    expect(host.querySelector("h2")?.textContent).toBe("Daftari la anwani");
    const headings = [...host.querySelectorAll(".soko-contact-groups h3")].map(
      (heading) => heading.textContent
    );
    expect(headings).toEqual(["A", "D", "K", "M", "O", "S", "#"]);
    // The letter index offers only letters that have someone.
    expect(
      [...host.querySelectorAll(".soko-contact-letters button")].map((button) => button.textContent)
    ).toEqual(headings);
    expect(host.querySelector(".soko-contact.helper small")?.textContent).toBe("Anatunza hesabu");

    const helpersOnly = [...host.querySelectorAll(".soko-contact-filters button")].find(
      (button) => button.textContent === "Wasaidizi"
    )!;
    act(() => (helpersOnly as HTMLButtonElement).click());
    expect(helpersOnly.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll(".soko-contact")).toHaveLength(3);

    act(() => (host.querySelector(".soko-contact") as HTMLButtonElement).click());
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ name: "Daftari" }));
  });
});
