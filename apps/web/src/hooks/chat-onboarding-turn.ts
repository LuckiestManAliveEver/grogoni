import type { Dispatch, SetStateAction } from "react";
import type { MarketplaceOnboardingView } from "@grogoni/shared-types";

import { getJson, postJson, putJson } from "../api-helpers";
import type { ChatMessage } from "../app-shell";
import { deviceOnlyAnchor, saveDeviceOnlyMessages } from "../chat-device-only-messages";
import { createClientMessageId, getErrorMessage } from "../chat-message-plumbing";
import {
  afterOnboardingSave,
  continueOnboardingChat,
  isOnboardingRequest,
  readPendingOnboardingChat,
  savePendingOnboardingChat,
  startOnboardingChat,
  type OnboardingChatStep,
  type OnboardingChatTurn
} from "../onboarding-chat";

type OnboardingScope = { accountId: string; threadId: string | null };

export interface OnboardingClient {
  load: () => Promise<MarketplaceOnboardingView>;
  update: (body: Record<string, unknown>) => Promise<MarketplaceOnboardingView>;
  provision: () => Promise<MarketplaceOnboardingView>;
  handover: () => Promise<MarketplaceOnboardingView>;
}

export const onboardingClient: OnboardingClient = {
  load: () => getJson<MarketplaceOnboardingView>("/v1/onboarding"),
  update: (body) => putJson<MarketplaceOnboardingView>("/v1/onboarding", body),
  provision: () => postJson<MarketplaceOnboardingView>("/v1/onboarding/provision", {}),
  handover: () => postJson<MarketplaceOnboardingView>("/v1/onboarding/handover", {})
};

/** A conversation belongs to one account and one thread: a reply elsewhere is not an answer. */
export function pendingOnboardingStep(scope: OnboardingScope): OnboardingChatStep | null {
  const pending = readPendingOnboardingChat();
  return pending?.accountId === scope.accountId && pending.threadId === scope.threadId
    ? pending.step
    : null;
}

export function rememberOnboardingStep(
  scope: OnboardingScope,
  step: OnboardingChatStep | null
): void {
  savePendingOnboardingChat(step === null ? null : { ...scope, step });
}

/**
 * Whether runOnboardingTurn would take this message, decided synchronously: an ordinary message
 * must reach the send path (and its outbox) without waiting on anything here.
 */
export function onboardingTurnApplies(scope: OnboardingScope, message: string): boolean {
  return pendingOnboardingStep(scope) !== null || isOnboardingRequest(message);
}

/**
 * Answers one message of the onboarding conversation on the device, without the model. Returns
 * false when there is nothing to onboard (already complete), so the message goes on as usual.
 * In a voice call the reply is read out like any other agent reply.
 */
export async function runOnboardingTurn(input: {
  scope: OnboardingScope;
  message: string;
  voiceCall: boolean;
  thread: string | null;
  chatMessages: ChatMessage[];
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  afterBubble: () => void;
  /** Hands over to the typed shop registration conversation; returns its first question. */
  beginShopRegistration: () => string;
  client?: OnboardingClient;
}): Promise<boolean> {
  const client = input.client ?? onboardingClient;
  const { scope } = input;
  const step = pendingOnboardingStep(scope);
  // Only a conversation already under way, or a clear ask to get started.
  if (step === null && !isOnboardingRequest(input.message)) return false;
  let turn: OnboardingChatTurn | null;
  try {
    turn =
      step === null
        ? startOnboardingChat(await client.load(), { voiceCall: input.voiceCall })
        : continueOnboardingChat(step, input.message);
  } catch {
    // The server cannot be reached: the usual assistant answers instead.
    rememberOnboardingStep(scope, null);
    return false;
  }
  if (turn === null) {
    rememberOnboardingStep(scope, null);
    return false;
  }
  const deviceOnlyAfter = deviceOnlyAnchor(input.chatMessages);
  const place = (author: "merchant" | "grogoniclaw", body: string) => {
    const placed: ChatMessage = {
      id: createClientMessageId(author === "merchant" ? "buyer" : "agent"),
      author,
      body,
      createdAt: new Date().toISOString(),
      deviceOnlyIn: input.thread,
      deviceOnlyAfter
    };
    saveDeviceOnlyMessages(scope.accountId, [placed]);
    input.setChatMessages((messages) => [...messages, placed]);
  };
  place("merchant", input.message);
  input.afterBubble();
  try {
    for (let hops = 0; hops < 3; hops += 1) {
      if (turn.kind === "save") {
        const saved = await client.update({
          participantRoles: turn.roles,
          acceptTerms: true,
          businessDescription: turn.description
        });
        turn = afterOnboardingSave(saved, { voiceCall: input.voiceCall });
        continue;
      }
      if (turn.kind === "handover") {
        await client.provision();
        const done = await client.handover();
        rememberOnboardingStep(scope, null);
        place(
          "grogoniclaw",
          done.introduction?.message ?? "Your shop's own assistant has taken over. You're all set."
        );
        return true;
      }
      break;
    }
  } catch (error) {
    rememberOnboardingStep(scope, null);
    place(
      "grogoniclaw",
      `I could not save that. ${getErrorMessage(error)} Say get started to try again.`
    );
    return true;
  }
  if (turn.kind === "ask") {
    rememberOnboardingStep(scope, turn.next);
    place("grogoniclaw", turn.reply);
  } else if (turn.kind === "create_shop") {
    rememberOnboardingStep(scope, null);
    // Typed only: the shop registration conversation asks for the name (a call is told to type).
    if (!input.voiceCall) input.beginShopRegistration();
    place("grogoniclaw", turn.reply);
  } else {
    rememberOnboardingStep(scope, null);
    if (turn.kind === "done" || turn.kind === "cancelled") place("grogoniclaw", turn.reply);
  }
  return true;
}
