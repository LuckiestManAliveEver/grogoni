import { describe, expect, it } from "vitest";
import {
  detectNavigation,
  navigationConfirmation,
  type VoiceDestination
} from "../apps/web/src/messaging/voice-navigation";
import {
  shellVoiceNavigation,
  voiceDestinationsFor
} from "../apps/web/src/messaging/voice-destinations";

/** A shop owner with the bottom bar, on a screen (so "back to the chat" is open too). */
const owner = new Set<VoiceDestination>(
  voiceDestinationsFor({ seller: true, hasShop: true, merchantTabs: true, screenOpen: true })
);
const names = ["Amani"];
const heard = (text: string, available: ReadonlySet<VoiceDestination> = owner) =>
  detectNavigation(text, available, names);

describe("voice navigation commands", () => {
  it.each([
    ["open products", "products", "en"],
    ["Open my customers.", "customers", "en"],
    ["show me the invoices page", "invoices", "en"],
    ["go to suppliers", "suppliers", "en"],
    ["take me to my reports please", "reports", "en"],
    ["Amani, open the POS", "pos", "en"],
    ["can you open my stock", "products", "en"],
    ["I want to see my deliveries", "logistics", "en"],
    ["open alerts", "notifications", "en"],
    ["back to customers", "customers", "en"],
    ["open my jobs", "jobs", "en"],
    ["go to my shop", "shop", "en"],
    ["open settings", "settings", "en"],
    ["go back to the chat", "chat", "en"],
    ["close this page", "chat", "en"],
    ["go back", "chat", "en"],
    ["close products", "chat", "en"],
    ["fungua bidhaa", "products", "sw"],
    ["nipeleke kwa wateja", "customers", "sw"],
    ["Amani, nionyeshe ankara zangu tafadhali", "invoices", "sw"],
    ["nenda kwenye ripoti", "reports", "sw"],
    ["naomba fungua kazi", "jobs", "sw"],
    ["rudi", "chat", "sw"],
    ["rudi kwa mazungumzo", "chat", "sw"],
    ["sawa, funga", "chat", "sw"]
  ] as const)("%s → %s", (text, destination, language) => {
    expect(heard(text)).toEqual({ destination, language });
  });

  it.each([
    // A request about the screen's contents is the agent's to answer.
    "show me customers who owe me money",
    "open products and add sugar",
    "how many products do I have",
    "add 10 bags of sugar to stock",
    // A bare destination is an answer to a question, not a command.
    "customers",
    "products please",
    // Two destinations: ambiguous.
    "open products customers",
    // Quoted speech is someone else's words.
    'he said "open products"',
    // Not a screen.
    "open the door",
    "close the call",
    "show me how to sell",
    "I want to see if sugar is in stock",
    ""
  ])("%s → the agent", (text) => {
    expect(heard(text)).toBeNull();
  });

  it("opens only what this person has: a buyer's request for stock goes to the agent", () => {
    const buyer = new Set(
      voiceDestinationsFor({
        seller: false,
        hasShop: false,
        merchantTabs: false,
        screenOpen: false
      })
    );
    expect(buyer.size).toBe(0);
    expect(heard("open products", buyer)).toBeNull();
    const shopper = new Set(
      voiceDestinationsFor({
        seller: false,
        buyer: true,
        hasShop: false,
        merchantTabs: false,
        screenOpen: false
      })
    );
    expect(heard("open products", shopper)).toBeNull();
    expect(heard("open the marketplace", shopper)).toEqual({
      destination: "marketplace",
      language: "en"
    });
    // "Back to the chat" needs a screen open.
    const inChat = new Set(
      voiceDestinationsFor({ seller: true, hasShop: true, merchantTabs: true, screenOpen: false })
    );
    expect(heard("go back to the chat", inChat)).toBeNull();
    expect(heard("open products", inChat)).toEqual({ destination: "products", language: "en" });
    // A seller still setting up a shop has the tabs but not the shop's screens.
    const settingUp = new Set(
      voiceDestinationsFor({ seller: true, hasShop: false, merchantTabs: true, screenOpen: false })
    );
    expect(heard("open my jobs", settingUp)).toEqual({ destination: "jobs", language: "en" });
    expect(heard("open customers", settingUp)).toBeNull();
  });

  describe("for a buyer", () => {
    const shopper = new Set(
      voiceDestinationsFor({
        seller: false,
        buyer: true,
        hasShop: false,
        merchantTabs: false,
        screenOpen: true
      })
    );
    it.each([
      ["open the marketplace", "marketplace", "en"],
      ["browse shops", "marketplace", "en"],
      ["show me the shops", "marketplace", "en"],
      ["Amani, take me to the market please", "marketplace", "en"],
      ["open my messages", "messages", "en"],
      ["show me my message history", "messages", "en"],
      ["go to my inbox", "messages", "en"],
      ["open the menu", "menu", "en"],
      ["go back to the chat", "chat", "en"],
      ["close this", "chat", "en"],
      ["nipeleke sokoni", "marketplace", "sw"],
      ["fungua maduka", "marketplace", "sw"],
      ["nionyeshe jumbe zangu", "messages", "sw"],
      ["fungua historia ya ujumbe", "messages", "sw"],
      ["fungua menyu", "menu", "sw"],
      ["rudi", "chat", "sw"]
    ] as const)("%s → %s", (text, destination, language) => {
      expect(heard(text, shopper)).toEqual({ destination, language });
    });

    it.each([
      // Shopping is the agent's: these name a place but ask for more.
      "show me shops that sell sugar",
      "open the cheapest shop",
      "find me rice in the market",
      "what is on the menu",
      // A shop owner's screens and tabs are not a buyer's (nor a shop, without one).
      "open my stock",
      "open my customers",
      "go to my jobs",
      "go to my shop",
      "open settings",
      // Bare places are answers.
      "marketplace",
      "messages"
    ])("%s → the agent", (text) => {
      expect(heard(text, shopper)).toBeNull();
    });

    it("opens the buyer's place over the chat, and closes it to go back", () => {
      const calls: string[] = [];
      const shell = (buyerPlaceOpen: boolean) =>
        shellVoiceNavigation({
          seller: false,
          buyer: true,
          hasShop: false,
          merchantTabs: false,
          screenShown: false,
          jobsOpen: false,
          shopHubOpen: false,
          buyerPlaceOpen,
          selectMerchantTab: (tab) => calls.push(`tab:${tab}`),
          closeJobs: () => calls.push("close-jobs"),
          closeShopHub: () => calls.push("close-hub"),
          closeBuyerPlaces: () => calls.push("close-places"),
          returnToChat: () => calls.push("chat"),
          openScreen: (screen) => calls.push(`screen:${screen}`),
          openBuyerPlace: (place) => calls.push(`place:${place}`)
        });
      expect(shell(false).available).not.toContain("chat");
      shell(false).go("marketplace");
      expect(calls).toEqual(["place:marketplace"]);
      calls.length = 0;
      // From the marketplace to messages: one place at a time.
      shell(true).go("messages");
      expect(calls).toEqual(["close-places", "place:messages"]);
      calls.length = 0;
      expect(shell(true).available).toContain("chat");
      shell(true).go("chat");
      expect(calls).toEqual(["close-places"]);
    });
  });

  it("offers a buyer who owns a shop their shop and settings, as the menu does", () => {
    const owningBuyer = new Set(
      voiceDestinationsFor({
        seller: false,
        buyer: true,
        hasShop: true,
        merchantTabs: false,
        screenOpen: false
      })
    );
    expect(heard("go to my shop", owningBuyer)).toEqual({ destination: "shop", language: "en" });
    expect(heard("fungua mipangilio", owningBuyer)).toEqual({
      destination: "settings",
      language: "sw"
    });
    // Still not the shop's own screens or the owner's bar: those are in seller mode.
    expect(heard("open my stock", owningBuyer)).toBeNull();
    expect(heard("go to my jobs", owningBuyer)).toBeNull();
  });

  it("does not offer a shop owner the buyer's places", () => {
    expect(heard("open the marketplace")).toBeNull();
    expect(heard("open my messages")).toBeNull();
  });

  it("confirms in the language it was asked in, with fixed words", () => {
    expect(navigationConfirmation({ destination: "customers", language: "en" })).toBe(
      "Opening customers."
    );
    expect(navigationConfirmation({ destination: "products", language: "sw" })).toBe(
      "Nafungua bidhaa."
    );
    expect(navigationConfirmation({ destination: "chat", language: "en" })).toBe(
      "Back to the chat."
    );
    expect(navigationConfirmation({ destination: "chat", language: "sw" })).toBe(
      "Tumerudi kwenye mazungumzo."
    );
    expect(navigationConfirmation({ destination: "marketplace", language: "en" })).toBe(
      "Opening the marketplace."
    );
    expect(navigationConfirmation({ destination: "messages", language: "sw" })).toBe(
      "Nafungua jumbe zako."
    );
  });
});
