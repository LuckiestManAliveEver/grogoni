import { onboardingRoleGuidance } from "./onboarding-guidance";
import type { MarketplaceOnboardingView, MarketplaceParticipantRole } from "@grogoni/shared-types";

/**
 * Marketplace onboarding as a conversation with Grogoni Shop, by text or in a voice call
 * (docs/marketplace/onboarding.md). Written by the app, not the model: roles, consent and the
 * handover are only ever saved from what the person said, and each consequential step needs a
 * plain yes. The server's onboarding view decides where to start, so the conversation resumes
 * wherever onboarding was left, on any device.
 *
 * The shop itself is still created by the existing typed shop registration flow
 * (shop-registration-chat.ts): a misheard name or phone number must not become a permanent shop,
 * so a call is asked to type it.
 */
export type OnboardingChatStep =
  | { step: "roles" }
  | { step: "describe"; roles: MarketplaceParticipantRole[] }
  | { step: "consent"; roles: MarketplaceParticipantRole[]; description: string | null }
  | { step: "handover" };

export type OnboardingChatTurn =
  | { kind: "ask"; next: OnboardingChatStep; reply: string }
  | { kind: "done"; reply: string }
  | { kind: "cancelled"; reply: string }
  | {
      kind: "save";
      roles: MarketplaceParticipantRole[];
      description: string | null;
    }
  | { kind: "create_shop"; reply: string }
  | { kind: "handover" };

const shopRoles = new Set<MarketplaceParticipantRole>([
  "photo_seller",
  "small_business",
  "reseller",
  "online_business"
]);

/** Spoken and shown in this order, so "one and four" or "1, 4" also answer. */
const roleChoices: Array<[MarketplaceParticipantRole, string]> = [
  ["customer", "buy"],
  ["photo_seller", "sell from photos"],
  ["sales_representative", "work as a sales rep"],
  ["small_business", "run a shop or wholesale business"],
  ["reseller", "resell"],
  ["online_business", "already sell online"],
  ["external_agent", "connect an agent"]
];

const wantsOnboarding =
  /^(?:(?:hi|hello|please)[,\s]+)?(?:(?:how\s+(?:do|can)\s+i|help\s+me|i\s+want\s+to|let'?s|i'?d\s+like\s+to)\s+)?(?:get\s+started|start(?=\s+(?:on|with)\s+grogoni)|join|sign\s+up|onboard(?:\s+me)?|continue\s+(?:my\s+)?(?:setup|onboarding)|finish\s+(?:my\s+)?(?:setup|onboarding))(?:\s+(?:on|with)\s+grogoni)?(?:\s+please)?[.!?]*$|^(?:i'?m|i\s+am)\s+new(?:\s+here)?[.!?]*$|^(?:nisaidie\s+kuanza|nianze\s+(?:vipi|aje)|nataka\s+kujiunga|jinsi\s+ya\s+kujiunga|naanzaje)[.!?]*$/iu;
const cancelWords = /^(?:cancel|stop|never\s*mind|not\s+now|later|acha|hapana|baadaye)[.!]*$/iu;
const yesWords =
  /^(?:yes|yeah|yep|yes\s+please|i\s+agree|agree|ok|okay|sure|go\s+ahead|ndio|ndiyo|sawa|nakubali)[.!]*$/iu;
const skipWords = /^(?:skip|no|none|nothing|ruka|hapana)[.!]*$/iu;

const numberWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  moja: 1,
  mbili: 2,
  tatu: 3,
  nne: 4,
  tano: 5,
  sita: 6,
  saba: 7
};

/**
 * Phrases for each role, English, Kiswahili and Sheng. Checked most specific first, and buying
 * before shop words, so "shop for" is a customer and not a shop owner.
 */
const rolePatterns: Array<[MarketplaceParticipantRole, RegExp]> = [
  [
    "sales_representative",
    /\b(?:sales\s*(?:rep|representative|agent|person|man|woman)|rep|mwakilishi|wakala\s+wa\s+mauzo)\b/iu
  ],
  [
    "online_business",
    /\b(?:online(?:\s+(?:business|shop|store))?|website|instagram|facebook|tiktok|whatsapp\s+business|jumia|mtandaoni)\b/iu
  ],
  ["photo_seller", /\b(?:photos?|pictures?|pics?|picha)\b/iu],
  ["reseller", /\b(?:resell(?:er|ing)?|re-sell|dalali|kuuza\s+tena)\b/iu],
  ["external_agent", /\b(?:(?:my|an|ai)\s+agent|bot|api|mcp|connect\s+an?\s+agent)\b/iu],
  ["customer", /\b(?:buy|buying|shop\s+for|shopping|customer|kununua|mnunuzi|nunua)\b/iu],
  [
    "small_business",
    /\b(?:shop|store|duka|wholesale|wholesaler|jumla|retail|rejareja|business|biashara|kiosk|kibanda)\b/iu
  ]
];

export function isOnboardingRequest(message: string): boolean {
  return wantsOnboarding.test(message.trim());
}

/** The roles a reply names, by words or by the numbers in the question; empty when none. */
export function parseParticipantRoles(message: string): MarketplaceParticipantRole[] {
  const text = message.toLowerCase();
  const found = new Set<MarketplaceParticipantRole>();
  // Numbers count only when the reply is nothing but numbers ("1 and 4", "moja na nne"), so
  // "I have 2 shops" is not a choice.
  const onlyNumbers =
    /^(?:[\s,.&]|and|na|[1-7]|one|two|three|four|five|six|seven|moja|mbili|tatu|nne|tano|sita|saba)+$/iu.test(
      text
    );
  for (const token of !onlyNumbers
    ? []
    : (text.match(
        /\b(?:[1-7]|one|two|three|four|five|six|seven|moja|mbili|tatu|nne|tano|sita|saba)\b/gu
      ) ?? [])) {
    const index = /^\d$/.test(token) ? Number(token) : numberWords[token];
    if (index) found.add(roleChoices[index - 1]![0]);
  }
  // Remove the matched words as we go, so "sales agent" is not also an "agent".
  let rest = text;
  for (const [role, pattern] of rolePatterns) {
    if (pattern.test(rest)) {
      found.add(role);
      rest = rest.replace(new RegExp(pattern.source, "giu"), " ");
    }
  }
  return roleChoices.map(([role]) => role).filter((role) => found.has(role));
}

function describeRoles(roles: MarketplaceParticipantRole[]): string {
  const words = roleChoices.filter(([role]) => roles.includes(role)).map(([, words]) => words);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]!;
}

const rolesQuestion =
  "Welcome to Grogoni. How will you use it? You can " +
  roleChoices.map(([, words], index) => `${index + 1}, ${words}`).join("; ") +
  ". More than one is fine. Say cancel to stop.";

export const onboardingConsentText =
  "Before we go on: shops are listed for buyers to find, a shop's own assistant works only for its " +
  "owner with the permissions they give it, and Grogoni Shop cannot see or run anyone's shop.";

function consentQuestion(roles: MarketplaceParticipantRole[], description: string | null) {
  return (
    `So you ${describeRoles(roles)}` +
    (description ? `, and you sell ${description}` : "") +
    `. ${onboardingConsentText} Say yes to agree.`
  );
}

const handoverQuestion =
  "Your shop is ready. Next it gets its own assistant, which works only for your shop and " +
  "learns your products, prices and customers. Grogoni Shop then steps back and keeps no access " +
  "to your shop. Say yes to set it up and hand over.";

/**
 * Where the conversation starts, from the server's view. `null` means there is nothing to do
 * here (onboarding is complete), so the message goes on to the usual assistant.
 */
export function startOnboardingChat(
  view: MarketplaceOnboardingView,
  options: { voiceCall: boolean }
): OnboardingChatTurn | null {
  switch (view.nextStep) {
    case "choose_roles":
      return { kind: "ask", next: { step: "roles" }, reply: rolesQuestion };
    case "accept_terms":
      return {
        kind: "ask",
        next: {
          step: "consent",
          roles: view.participantRoles,
          description: view.businessDescription
        },
        reply: consentQuestion(view.participantRoles, view.businessDescription)
      };
    case "create_shop":
      return shopTurn(options.voiceCall);
    case "provision_agent":
    case "handover":
      return { kind: "ask", next: { step: "handover" }, reply: handoverQuestion };
    default:
      return null;
  }
}

function shopTurn(voiceCall: boolean): OnboardingChatTurn {
  return {
    kind: "create_shop",
    reply: voiceCall
      ? "Next is your shop. Its name and phone number need to be exact, so please type them: " +
        "after the call, write “open a shop” here, or tap Set up my shop."
      : "Next is your shop. What is it called? Say cancel at any time to stop."
  };
}

export function continueOnboardingChat(
  state: OnboardingChatStep,
  message: string
): OnboardingChatTurn {
  const text = message.trim();
  if (cancelWords.test(text))
    return {
      kind: "cancelled",
      reply: "No problem. Your progress is saved: say get started whenever you want to go on."
    };
  if (state.step === "roles") {
    const roles = parseParticipantRoles(text);
    if (!roles.length)
      return {
        kind: "ask",
        next: state,
        reply:
          "Sorry, I did not catch that. " + rolesQuestion.replace(/^Welcome to Grogoni\. /u, "")
      };
    return roles.some((role) => shopRoles.has(role))
      ? {
          kind: "ask",
          next: { step: "describe", roles },
          reply: "Great. In a few words, what do you sell? Or say skip."
        }
      : {
          kind: "ask",
          next: { step: "consent", roles, description: null },
          reply: consentQuestion(roles, null)
        };
  }
  if (state.step === "describe") {
    const description = skipWords.test(text) ? null : text.replace(/\s+/gu, " ").slice(0, 500);
    return {
      kind: "ask",
      next: { step: "consent", roles: state.roles, description },
      reply: consentQuestion(state.roles, description)
    };
  }
  if (state.step === "consent")
    return yesWords.test(text)
      ? { kind: "save", roles: state.roles, description: state.description }
      : {
          kind: "cancelled",
          reply: "Nothing is saved without your yes. Say get started when you are ready."
        };
  return yesWords.test(text)
    ? { kind: "handover" }
    : {
        kind: "cancelled",
        reply: "Your shop is unchanged. Say get started when you want its assistant set up."
      };
}

/** What to say once the answers are saved, from the server's updated view. */
export function afterOnboardingSave(
  view: MarketplaceOnboardingView,
  options: { voiceCall: boolean }
): OnboardingChatTurn {
  if (view.status === "completed")
    return {
      kind: "done",
      reply: ["You're all set.", ...onboardingRoleGuidance(view.participantRoles)].join(" ")
    };
  return startOnboardingChat(view, options) ?? { kind: "done", reply: "You're all set." };
}

// The conversation's place, kept for this tab like shop registration's.
const storageKey = "grogoni.onboarding-chat.v1";
const pendingLifetimeMs = 30 * 60 * 1000;
let memoryPending: string | null = null;

export interface PendingOnboardingChat {
  accountId: string;
  threadId: string | null;
  step: OnboardingChatStep;
}

export function savePendingOnboardingChat(pending: PendingOnboardingChat | null): void {
  memoryPending = pending === null ? null : JSON.stringify({ ...pending, savedAt: Date.now() });
  try {
    if (memoryPending === null) sessionStorage.removeItem(storageKey);
    else sessionStorage.setItem(storageKey, memoryPending);
  } catch {
    // The copy in memory carries on.
  }
}

export function readPendingOnboardingChat(): PendingOnboardingChat | null {
  try {
    const raw = memoryPending ?? sessionStorage.getItem(storageKey);
    if (raw === null) return null;
    const { savedAt, ...pending } = JSON.parse(raw) as PendingOnboardingChat & { savedAt?: number };
    const fresh = typeof savedAt === "number" && Date.now() - savedAt < pendingLifetimeMs;
    const valid =
      typeof pending.accountId === "string" &&
      ["roles", "describe", "consent", "handover"].includes(pending.step?.step);
    return fresh && valid ? pending : null;
  } catch {
    return null;
  }
}
