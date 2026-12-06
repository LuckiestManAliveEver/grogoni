// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketplaceOnboardingView } from "../packages/shared-types/src";
import type { ChatMessage } from "../apps/web/src/app-shell";
import {
  continueOnboardingChat,
  isOnboardingRequest,
  parseParticipantRoles,
  savePendingOnboardingChat,
  startOnboardingChat
} from "../apps/web/src/onboarding-chat";
import { routeReplies } from "../apps/web/src/messaging/conversation-voice";
import {
  pendingOnboardingStep,
  runOnboardingTurn,
  type OnboardingClient
} from "../apps/web/src/hooks/chat-onboarding-turn";

function view(overrides: Partial<MarketplaceOnboardingView> = {}): MarketplaceOnboardingView {
  return {
    participantRoles: [],
    needsShop: false,
    steps: {
      account: "done",
      consent: "pending",
      shop: "not_needed",
      agent: "not_needed",
      marketplace: "not_needed",
      handover: "not_needed"
    },
    nextStep: "choose_roles",
    businessId: null,
    businessDescription: null,
    status: "in_progress",
    completedAt: null,
    introduction: null,
    ...overrides
  };
}

describe("onboarding conversation rules", () => {
  it("starts only on a clear ask, in English or Kiswahili", () => {
    for (const ask of [
      "get started",
      "How do I get started on Grogoni?",
      "help me get started",
      "I'm new here",
      "continue my setup",
      "nisaidie kuanza",
      "start on Grogoni",
      "Nataka kujiunga"
    ])
      expect(isOnboardingRequest(ask), ask).toBe(true);
    for (const other of [
      "get started on the invoice for Amina",
      "how do I start a return",
      "start",
      "I want sugar"
    ])
      expect(isOnboardingRequest(other), other).toBe(false);
  });

  it("hears roles in words or numbers, and several at once", () => {
    expect(parseParticipantRoles("I want to buy")).toEqual(["customer"]);
    expect(parseParticipantRoles("I shop for my family")).toEqual(["customer"]);
    expect(parseParticipantRoles("I run a duka and sell on Instagram")).toEqual([
      "small_business",
      "online_business"
    ]);
    expect(parseParticipantRoles("I have an online business")).toEqual(["online_business"]);
    expect(parseParticipantRoles("I'm a sales agent")).toEqual(["sales_representative"]);
    expect(parseParticipantRoles("connect an agent")).toEqual(["external_agent"]);
    expect(parseParticipantRoles("1 and 4")).toEqual(["customer", "small_business"]);
    expect(parseParticipantRoles("moja na tano")).toEqual(["customer", "reseller"]);
    expect(parseParticipantRoles("I sell from photos")).toEqual(["photo_seller"]);
    // A number inside a sentence is not a choice.
    expect(parseParticipantRoles("I have 2 kids")).toEqual([]);
    expect(parseParticipantRoles("hmm")).toEqual([]);
  });

  it("asks what a seller sells, then saves only on a yes", () => {
    const start = startOnboardingChat(view(), { voiceCall: false });
    expect(start).toMatchObject({ kind: "ask", next: { step: "roles" } });
    const describe = continueOnboardingChat({ step: "roles" }, "I resell phones");
    expect(describe).toMatchObject({
      kind: "ask",
      next: { step: "describe", roles: ["reseller"] }
    });
    const consent = continueOnboardingChat(
      { step: "describe", roles: ["reseller"] },
      "phone accessories"
    );
    expect(consent).toMatchObject({ kind: "ask", next: { step: "consent" } });
    expect(consent.kind === "ask" && consent.reply).toContain("Grogoni Shop cannot see or run");
    const state = {
      step: "consent",
      roles: ["reseller"],
      description: "phone accessories"
    } as const;
    expect(continueOnboardingChat(state, "ndio")).toEqual({
      kind: "save",
      roles: ["reseller"],
      description: "phone accessories"
    });
    expect(continueOnboardingChat(state, "maybe").kind).toBe("cancelled");
    expect(continueOnboardingChat({ step: "roles" }, "cancel").kind).toBe("cancelled");
  });

  it("resumes from the server's view, and asks a caller to type the shop's details", () => {
    expect(
      startOnboardingChat(view({ nextStep: "create_shop" }), { voiceCall: true })
    ).toMatchObject({ kind: "create_shop", reply: expect.stringContaining("type them") });
    expect(
      startOnboardingChat(view({ nextStep: "provision_agent" }), { voiceCall: true })
    ).toMatchObject({ kind: "ask", next: { step: "handover" } });
    expect(
      startOnboardingChat(view({ nextStep: null, status: "completed" }), { voiceCall: false })
    ).toBeNull();
  });
});

describe("onboarding conversation on the device", () => {
  const scope = { accountId: "account-1", threadId: "thread-1" };
  let messages: ChatMessage[];
  beforeEach(() => {
    messages = [];
    savePendingOnboardingChat(null);
    sessionStorage.clear();
  });
  const say = (text: string, client: OnboardingClient, voiceCall = false) =>
    runOnboardingTurn({
      scope,
      message: text,
      voiceCall,
      thread: scope.threadId,
      chatMessages: messages,
      setChatMessages: (update) => {
        messages = typeof update === "function" ? update(messages) : update;
      },
      afterBubble: () => undefined,
      beginShopRegistration: vi.fn(() => "What is it called?"),
      client
    });
  const replies = () => messages.filter((m) => m.author === "grogoniclaw").map((m) => m.body);

  it("takes a customer from hello to done in a call, saving once on yes", async () => {
    const update = vi.fn(async () => view({ status: "completed", nextStep: null }));
    const client: OnboardingClient = {
      load: async () => view(),
      update,
      provision: vi.fn(),
      handover: vi.fn()
    };
    expect(await say("I want sugar", client, true)).toBe(false);
    expect(await say("get started", client, true)).toBe(true);
    expect(await say("one", client, true)).toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect(await say("yes", client, true)).toBe(true);
    expect(update).toHaveBeenCalledWith({
      participantRoles: ["customer"],
      acceptTerms: true,
      businessDescription: null
    });
    expect(replies().at(-1)).toContain("You're all set");
    expect(pendingOnboardingStep(scope)).toBeNull();
    // Every reply is an agent message the call reads out; every utterance is shown as sent.
    expect(messages.map((m) => m.author)).toEqual([
      "merchant",
      "grogoniclaw",
      "merchant",
      "grogoniclaw",
      "merchant",
      "grogoniclaw"
    ]);
  });

  it("is read aloud by a call like any agent reply", async () => {
    const client: OnboardingClient = {
      load: async () => view(),
      update: vi.fn(),
      provision: vi.fn(),
      handover: vi.fn()
    };
    const seen = new Set<string>();
    await say("get started", client, true);
    const spokenText: string[] = [];
    routeReplies(messages, {
      seen,
      spoken: new Set(),
      busy: false,
      voice: { preview: () => undefined, final: (text: string) => spokenText.push(text) },
      call: { spokenMessages: 1, startedAt: new Date(Date.now() - 1_000) }
    });
    expect(spokenText).toHaveLength(1);
    expect(spokenText[0]).toContain("How will you use it?");
  });

  it("hands a typed seller to shop registration, but tells a caller to type it", async () => {
    const client: OnboardingClient = {
      load: async () => view(),
      update: async () => view({ nextStep: "create_shop", needsShop: true }),
      provision: vi.fn(),
      handover: vi.fn()
    };
    await say("get started", client);
    await say("I run a shop", client);
    await say("skip", client);
    const begin = vi.fn(() => "What is it called?");
    await runOnboardingTurn({
      scope,
      message: "yes",
      voiceCall: false,
      thread: scope.threadId,
      chatMessages: messages,
      setChatMessages: (update) => {
        messages = typeof update === "function" ? update(messages) : update;
      },
      afterBubble: () => undefined,
      beginShopRegistration: begin,
      client
    });
    expect(begin).toHaveBeenCalledOnce();
    expect(replies().at(-1)).toContain("What is it called?");

    // The same point reached in a call: no registration starts, the caller is asked to type.
    const called = vi.fn(() => "x");
    await runOnboardingTurn({
      scope,
      message: "get started",
      voiceCall: true,
      thread: scope.threadId,
      chatMessages: messages,
      setChatMessages: (update) => {
        messages = typeof update === "function" ? update(messages) : update;
      },
      afterBubble: () => undefined,
      beginShopRegistration: called,
      client: { ...client, load: async () => view({ nextStep: "create_shop" }) }
    });
    expect(called).not.toHaveBeenCalled();
    expect(replies().at(-1)).toContain("please type them");
  });

  it("sets up the shop's agent and hands over on a spoken yes", async () => {
    const provision = vi.fn(async () => view({ nextStep: "handover" }));
    const handover = vi.fn(async () =>
      view({
        status: "completed",
        nextStep: null,
        introduction: {
          agentId: "a",
          agentName: "Amani Helper",
          businessId: "b",
          message: "Amani Cereals is ready. From now on Amani Helper is your shop's own assistant."
        }
      })
    );
    const client = {
      load: async () => view({ nextStep: "provision_agent", needsShop: true }),
      update: vi.fn(),
      provision,
      handover
    };
    await say("continue my setup", client, true);
    expect(provision).not.toHaveBeenCalled();
    await say("ndiyo", client, true);
    expect(provision).toHaveBeenCalledOnce();
    expect(handover).toHaveBeenCalledOnce();
    expect(replies().at(-1)).toContain("Amani Helper is your shop's own assistant");
  });

  it("lets the usual assistant answer when onboarding is complete or unreachable", async () => {
    const done = {
      load: async () => view({ status: "completed", nextStep: null }),
      update: vi.fn(),
      provision: vi.fn(),
      handover: vi.fn()
    };
    expect(await say("get started", done)).toBe(false);
    const offline = { ...done, load: () => Promise.reject(new Error("offline")) };
    expect(await say("get started", offline)).toBe(false);
    expect(messages).toEqual([]);
  });

  it("says what went wrong when saving fails, and starts over cleanly", async () => {
    const client = {
      load: async () => view(),
      update: () => Promise.reject(new Error("Network unavailable.")),
      provision: vi.fn(),
      handover: vi.fn()
    };
    await say("get started", client);
    await say("buy", client);
    await say("yes", client);
    expect(replies().at(-1)).toContain("I could not save that.");
    expect(pendingOnboardingStep(scope)).toBeNull();
  });
});

describe("onboarding role guidance", () => {
  it("points each chosen role at its next step, in a stable order, and never grants access", async () => {
    const { onboardingRoleGuidance } = await import("../apps/web/src/onboarding-guidance");
    const lines = onboardingRoleGuidance(["external_agent", "sales_representative"]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("ask its owner to invite you as staff");
    expect(lines[1]).toContain("Connect an agent under Settings, Agents working for you");
    expect(onboardingRoleGuidance([])[0]).toContain("search every shop");
  });
});
