import { useEffect, useRef } from "react";
import type { ConversationView } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";

/**
 * Seller setup turns: post onboarding messages into the home conversation when a new shop is created.
 * Following the pattern from seller-today-turn: each turn is a real message, posted idempotently once.
 */

/** Whether this is the first time showing the setup wizard (business just created). */
export function isFirstSetup(businessId: string | null, businessCreatedAt: string | null): boolean {
  if (businessId === null || businessCreatedAt === null) return false;
  const created = new Date(businessCreatedAt);
  const now = new Date();
  // Show setup wizard if business was created less than 1 hour ago
  return now.getTime() - created.getTime() < 60 * 60 * 1000;
}

/** Idempotent message ID for setup wizard. */
export function setupWizardClientMessageId(shopId: string): string {
  return `seller-setup-wizard-${shopId}`;
}

/**
 * Whether the open conversation is the seller's home: the permanent daemon thread for this shop.
 */
export function isSellerCanvasHome(
  view: ConversationView | null | unknown,
  shopId: string | null
): view is ConversationView {
  if (view === null || shopId === null || typeof view !== 'object') return false;
  const viewObj = view as Record<string, unknown>;
  if (!viewObj.conversation || typeof viewObj.conversation !== 'object') return false;
  const conversation = viewObj.conversation;
  return (
    conversation.kind === "personal" &&
    conversation.isPermanentDaemon === true &&
    !conversation.helpTopic &&
    !conversation.taskParentConversationId &&
    (conversation.activeShopId === shopId || conversation.activeShopId === null)
  );
}

/** Setup wizard turn is missing from the conversation. */
export function needsSetupWizardTurn(
  view: ConversationView | null,
  shopId: string | null
): view is ConversationView {
  if (!isSellerCanvasHome(view, shopId)) return false;
  return !view.messages.some(
    (message) =>
      message.content.type === "seller-setup-wizard" && message.content.shopId === shopId
  );
}

/**
 * Posts the setup wizard turn when a new shop is created and not yet shown.
 */
export function useSetupWizardTurn(input: {
  enabled: boolean;
  shopId: string | null;
  view: ConversationView | null;
}) {
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    if (
      !input.enabled ||
      !needsSetupWizardTurn(input.view, input.shopId) ||
      input.view?.conversation.id === undefined ||
      input.shopId === null
    )
      return;

    const key = input.shopId;
    if (attempted.current.has(key)) return;
    attempted.current.add(key);

    void postJson("/v1/messages", {
      conversationId: input.view.conversation.id,
      clientMessageId: setupWizardClientMessageId(input.shopId),
      author: "agent",
      content: { type: "seller-setup-wizard", shopId: input.shopId },
      clientTimestamp: new Date().toISOString()
    });
  }, [input.enabled, input.view?.conversation.id, input.shopId]);
}

/** First product onboarding turn is missing from the conversation. */
export function needsFirstProductTurn(
  view: ConversationView | null,
  shopId: string | null,
  productCount: number
): view is ConversationView {
  if (!isSellerCanvasHome(view, shopId)) return false;
  if (productCount > 0) return false; // Already has products
  return !view.messages.some(
    (message) =>
      message.content.type === "seller-first-product" && message.content.shopId === shopId
  );
}

/** Idempotent message ID for first product onboarding. */
export function firstProductClientMessageId(shopId: string): string {
  return `seller-first-product-${shopId}`;
}

/**
 * Posts the first product onboarding turn when the catalogue is empty.
 */
export function useFirstProductTurn(input: {
  enabled: boolean;
  shopId: string | null;
  view: ConversationView | null;
  productCount: number;
}) {
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    if (
      !input.enabled ||
      !needsFirstProductTurn(input.view, input.shopId, input.productCount) ||
      input.view?.conversation.id === undefined ||
      input.shopId === null
    )
      return;

    const key = input.shopId;
    if (attempted.current.has(key)) return;
    attempted.current.add(key);

    void postJson("/v1/messages", {
      conversationId: input.view.conversation.id,
      clientMessageId: firstProductClientMessageId(input.shopId),
      author: "agent",
      content: { type: "seller-first-product", shopId: input.shopId },
      clientTimestamp: new Date().toISOString()
    });
  }, [input.enabled, input.view?.conversation.id, input.shopId, input.productCount]);
}

/** First product success turn is missing from the conversation. */
export function needsFirstProductSuccessTurn(
  view: ConversationView | null,
  shopId: string | null,
  productCount: number
): view is ConversationView {
  if (!isSellerCanvasHome(view, shopId)) return false;
  if (productCount !== 1) return false; // Only when exactly 1 product
  return !view.messages.some(
    (message) =>
      message.content.type === "seller-first-product-success" && message.content.shopId === shopId
  );
}

/** Idempotent message ID for first product success. */
export function firstProductSuccessClientMessageId(shopId: string): string {
  return `seller-first-product-success-${shopId}`;
}

/**
 * Posts the first product success turn when the first product is added.
 */
export function useFirstProductSuccessTurn(input: {
  enabled: boolean;
  shopId: string | null;
  view: ConversationView | null;
  productCount: number;
}) {
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    if (
      !input.enabled ||
      !needsFirstProductSuccessTurn(input.view, input.shopId, input.productCount) ||
      input.view?.conversation.id === undefined ||
      input.shopId === null
    )
      return;

    const key = input.shopId;
    if (attempted.current.has(key)) return;
    attempted.current.add(key);

    void postJson("/v1/messages", {
      conversationId: input.view.conversation.id,
      clientMessageId: firstProductSuccessClientMessageId(input.shopId),
      author: "agent",
      content: { type: "seller-first-product-success", shopId: input.shopId },
      clientTimestamp: new Date().toISOString()
    });
  }, [input.enabled, input.view?.conversation.id, input.shopId, input.productCount]);
}
