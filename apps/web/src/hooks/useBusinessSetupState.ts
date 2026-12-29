import { useState, type Dispatch, type SetStateAction } from "react";

import type { CountryCode } from "libphonenumber-js";
import type {
  AccountShopSummary,
  ConversationInboxItem,
  ConversationMessageSummary,
  ConversationView
} from "@grogoni/shared-types";

import type { GrogoniMode } from "../app-shell";
import { navigateToOwnerRoute } from "../browser-navigation";
import { getErrorMessage } from "../chat-message-plumbing";
import { getJson, postJson, putJson } from "../api-helpers";
import { getCountryDialCode } from "../country-dial-codes";
import { loadPhoneTools } from "../phone-tools-loader";
import { createDefaultAgent, readStoredOwnerAuth } from "../owner-app-bootstrap";
import { ownedShop } from "../stored-shop";
import {
  activeAgentStorageKey,
  activeBusinessStorageKey,
  legacyActiveBusinessStorageKey,
  setupDraftStorageKey,
  type ActiveBusiness,
  type AgentSettings,
  type BusinessResponse,
  type CountryDialCode,
  type SessionResponse,
  type SupportedLanguage
} from "../grogoni-application-shared";

interface UseBusinessSetupStateDeps {
  business: ActiveBusiness | null;
  setBusiness: Dispatch<SetStateAction<ActiveBusiness | null>>;
  session: SessionResponse | null;
  setSession: Dispatch<SetStateAction<SessionResponse | null>>;
  setAgentSettings: Dispatch<SetStateAction<AgentSettings>>;
  setMode: Dispatch<SetStateAction<GrogoniMode>>;
  setView: (view: "chat") => void;
  refreshSession: () => Promise<void>;
  setConversationInbox: Dispatch<SetStateAction<ConversationInboxItem[]>>;
  setActiveConversationId: Dispatch<SetStateAction<string | null>>;
  loadConversationThread: (conversationId: string) => Promise<void>;
  setStatusMessage: (message: string) => void;
  initialSetupDraft: {
    businessName?: string;
    language?: SupportedLanguage;
    open?: boolean;
    phoneNumber?: string;
  } | null;
  initialCountryCode: CountryDialCode;
  /** Set when setup began in the market: a new shop then opens at its own counter there. */
  openCounter?: () => (() => void) | null;
  registerReset: (domainKey: string, fn: () => void) => void;
}

export function useBusinessSetupState(deps: UseBusinessSetupStateDeps) {
  const [businessName, setBusinessName] = useState(deps.initialSetupDraft?.businessName ?? "");
  const [language, setLanguage] = useState<SupportedLanguage>(
    deps.initialSetupDraft?.language ?? "en"
  );
  const [businessSetupStep, setBusinessSetupStep] = useState<"phone" | "details">("phone");
  const [shopPhoneCountryCode, setShopPhoneCountryCode] = useState<CountryDialCode>(
    deps.initialCountryCode
  );
  const [shopPhoneNumber, setShopPhoneNumber] = useState(() => {
    const initialOwnerAuth = readStoredOwnerAuth();
    return initialOwnerAuth !== null && !initialOwnerAuth.contact.includes("@")
      ? initialOwnerAuth.contact
      : (deps.initialSetupDraft?.phoneNumber ?? "");
  });
  // A reload during setup reopens it with what was typed (the draft is saved as it changes).
  const [isBusinessSetupOpen, setIsBusinessSetupOpen] = useState(
    deps.initialSetupDraft?.open === true && deps.business === null
  );

  async function saveOwnerPhoneForShop(phoneNumber: string, country: CountryCode) {
    if (deps.session === null) {
      deps.setStatusMessage("Your session has expired. Sign in again.");
      return;
    }

    try {
      const response = await putJson<{ user: SessionResponse["user"] }>("/account/phone", {
        phoneNumber,
        country
      });
      deps.setSession((current) =>
        current === null
          ? current
          : {
              ...current,
              user: response.user
            }
      );
      setShopPhoneNumber(response.user.phoneNumberE164 ?? phoneNumber);
      setBusinessSetupStep("details");
      deps.setStatusMessage("Phone number saved. Add your shop details.");
    } catch (error) {
      deps.setStatusMessage(getErrorMessage(error));
    }
  }

  async function createInitialOwnerControlsMessage(shopId: string, show = true) {
    try {
      let response = await getJson<{ conversations: ConversationInboxItem[] }>("/v1/conversations");
      let conversationId =
        response.conversations.find(
          (conversation) =>
            conversation.kind === "personal" &&
            (conversation.activeShopId === shopId || conversation.activeShopId === null)
        )?.id ?? null;

      if (conversationId === null) {
        const created = await postJson<ConversationView>("/v1/conversations", {
          kind: "personal",
          activeShopId: shopId,
          title: "Grogoni agent"
        });
        conversationId = created.conversation.id;
        response = await getJson<{ conversations: ConversationInboxItem[] }>("/v1/conversations");
        deps.setConversationInbox(
          response.conversations.filter((item) => !item.taskParentConversationId)
        );
      }

      await postJson<ConversationMessageSummary>("/v1/messages", {
        conversationId,
        clientMessageId: `shop-welcome-owner-controls-${shopId}`,
        author: "agent",
        content: { type: "owner-controls", shopId },
        clientTimestamp: new Date().toISOString()
      });
      if (!show) return;
      deps.setActiveConversationId(conversationId);
      navigateToOwnerRoute({ mode: "seller", view: "chat", conversationId }, { replace: true });
      await deps.loadConversationThread(conversationId);
    } catch {
      // Shop creation remains successful if messaging is temporarily unavailable.
      // The idempotent client message ID allows a later retry without duplicates.
    }
  }

  /**
   * A new shop's own assistant is set up and takes over straight away, rather than as two more
   * taps on the home card. Both calls are idempotent; if either fails (say, the owner never went
   * through marketplace onboarding), the home card offers it again.
   */
  async function handOverToShopAssistant() {
    try {
      await postJson("/v1/onboarding/provision", {});
      await postJson("/v1/onboarding/handover", {});
    } catch {
      // The shop is open either way.
    }
  }

  async function createBusiness(phone?: { phoneNumber: string; country: CountryCode }) {
    if (deps.business !== null) {
      setIsBusinessSetupOpen(false);
      deps.setStatusMessage("This account has already registered a store.");
      return;
    }

    if (businessName.trim().length === 0) {
      deps.setStatusMessage("Business name is required");
      return;
    }

    if (deps.session === null) {
      deps.setStatusMessage("Sign up or log in before setting up a business");
      return;
    }

    try {
      const selectedPhoneCountry = getCountryDialCode(shopPhoneCountryCode);
      const phoneNumber =
        phone?.phoneNumber ??
        (await loadPhoneTools()).normalizeOwnerPhoneInput(
          shopPhoneNumber,
          selectedPhoneCountry.countryCode
        );
      deps.setStatusMessage(
        await registerBusiness({
          name: businessName.trim(),
          language,
          phoneNumber,
          phoneCountry: phone?.country ?? selectedPhoneCountry.countryCode
        })
      );
    } catch (error) {
      deps.setStatusMessage(getErrorMessage(error));
    }
  }

  /** The same registration the setup form runs, for the marketplace agent's chat. */
  async function registerShopFromChat(input: { name: string; phoneNumber: string | null }) {
    const selectedPhoneCountry = getCountryDialCode(shopPhoneCountryCode);
    const phoneNumber =
      input.phoneNumber === null
        ? null
        : (await loadPhoneTools()).normalizeOwnerPhoneInput(
            input.phoneNumber,
            selectedPhoneCountry.countryCode
          );
    return registerBusiness({
      name: input.name,
      language,
      viaAssistant: true,
      ...(phoneNumber === null
        ? {}
        : {
            phoneNumber,
            phoneCountry: selectedPhoneCountry.countryCode
          })
    });
  }

  async function registerBusiness(body: {
    name: string;
    language: string;
    phoneNumber?: string;
    phoneCountry?: string;
    viaAssistant?: boolean;
  }): Promise<string> {
    let response: BusinessResponse;
    try {
      response = await postJson<BusinessResponse>("/businesses", body);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== "store_already_registered") throw error;
      // This account already owns a shop (made on another device, or the first create's reply
      // was lost). Open that shop instead of leaving the person on an error.
      const shops = await getJson<{ shops: AccountShopSummary[] }>("/v1/shops").catch(() => null);
      if (shops === null) {
        setIsBusinessSetupOpen(false);
        return "This account already has a shop, but it could not be opened just now. Check your connection, then tap Sell again.";
      }
      const existing = ownedShop(shops.shops);
      if (existing === null) throw error;
      await openCreatedBusiness(existing, false);
      return `You already have a shop, ${existing.name}. Opened it.`;
    }
    await openCreatedBusiness({ ...response.business, role: response.membership.role }, true);
    return "Business ready. Seller controls are now active.";
  }

  async function openCreatedBusiness(nextBusiness: ActiveBusiness, isNew: boolean) {
    const nextAgent = createDefaultAgent(nextBusiness);
    localStorage.setItem(activeBusinessStorageKey, JSON.stringify(nextBusiness));
    localStorage.removeItem(legacyActiveBusinessStorageKey);
    localStorage.setItem(activeAgentStorageKey, JSON.stringify(nextAgent));
    localStorage.removeItem(setupDraftStorageKey);
    const openCounter = deps.openCounter?.() ?? null;
    if (openCounter !== null) {
      // The form stays up, busy, until the counter is there: no chat screen in between.
      if (isNew) {
        await handOverToShopAssistant();
        await createInitialOwnerControlsMessage(nextBusiness.id, false);
      }
      openCounter();
      return;
    }
    deps.setBusiness(nextBusiness);
    deps.setAgentSettings(nextAgent);
    setIsBusinessSetupOpen(false);
    deps.setMode("seller");
    navigateToOwnerRoute({ mode: "seller", view: "chat" }, { replace: true });
    await deps.refreshSession();
    if (isNew) {
      await handOverToShopAssistant();
      await createInitialOwnerControlsMessage(nextBusiness.id);
    }
    deps.setView("chat");
  }

  deps.registerReset("business-setup", () => {
    setBusinessName("");
    setShopPhoneNumber("");
    // language/businessSetupStep/shopPhoneCountryCode/isBusinessSetupOpen were never included in
    // resetClientToStartup's reset sweep before this extraction - same class of pre-existing gap
    // this effort already found and fixed for purchaseReceipts (Phase 4) and the product stock
    // fields (Phase 8). Fixed here rather than carried forward.
    setLanguage(deps.initialSetupDraft?.language ?? "en");
    setBusinessSetupStep("phone");
    setShopPhoneCountryCode(deps.initialCountryCode);
    setIsBusinessSetupOpen(false);
  });

  return {
    businessName,
    setBusinessName,
    language,
    setLanguage,
    businessSetupStep,
    setBusinessSetupStep,
    shopPhoneCountryCode,
    setShopPhoneCountryCode,
    shopPhoneNumber,
    setShopPhoneNumber,
    isBusinessSetupOpen,
    setIsBusinessSetupOpen,
    saveOwnerPhoneForShop,
    createBusiness,
    registerShopFromChat,
    createInitialOwnerControlsMessage
  };
}
