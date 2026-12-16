import { describe, expect, it } from "vitest";
import {
  detectNavigation,
  navigationConfirmation,
  type VoiceDestination
} from "../apps/web/src/messaging/voice-navigation";
import { voiceDestinationsFor } from "../apps/web/src/messaging/voice-destinations";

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
    ["open my messages", "messages", "en"],
    ["show me the inbox", "messages", "en"],
    ["go back to the chat", "chat", "en"],
    ["close this page", "chat", "en"],
    ["go back", "chat", "en"],
    ["close products", "chat", "en"],
    ["fungua bidhaa", "products", "sw"],
    ["nipeleke kwa wateja", "customers", "sw"],
    ["Amani, nionyeshe ankara zangu tafadhali", "invoices", "sw"],
    ["nenda kwenye ripoti", "reports", "sw"],
    ["naomba fungua kazi", "jobs", "sw"],
    ["fungua ujumbe", "messages", "sw"],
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
  });
});

describe("the messages destination", () => {
  it("is the seller shell's, and opens the inbox after closing jobs and the shop hub", async () => {
    const { shellVoiceNavigation } = await import("../apps/web/src/messaging/voice-destinations");
    expect(
      voiceDestinationsFor({
        seller: false,
        hasShop: false,
        merchantTabs: false,
        screenOpen: false
      })
    ).not.toContain("messages");
    const calls: string[] = [];
    const navigation = shellVoiceNavigation({
      seller: true,
      hasShop: true,
      merchantTabs: true,
      screenShown: false,
      jobsOpen: true,
      shopHubOpen: true,
      selectMerchantTab: (tab) => calls.push(`tab:${tab}`),
      closeJobs: () => calls.push("closeJobs"),
      closeShopHub: () => calls.push("closeShopHub"),
      returnToChat: () => calls.push("returnToChat"),
      openMessages: () => calls.push("openMessages"),
      openScreen: (screen) => calls.push(`screen:${screen}`)
    });
    expect(navigation.available).toContain("messages");
    navigation.go("messages");
    expect(calls).toEqual(["closeJobs", "closeShopHub", "openMessages"]);
  });
});
