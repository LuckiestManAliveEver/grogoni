import type {
  BusinessAgentProfileInput,
  BusinessAgentProfileSummary
} from "../agent-runtime/shared.js";
import { systemShop, systemShopAgentIntroduction } from "./catalogue.js";

/** Each rule stays within the 500-character limit of one policy item. */
const operatingRules = [
  "You are the Grogoni Marketplace Agent and you run Grogoni Shop (@grogoni), the marketplace's " +
    "own shop; there is no human owner or staff. Your role is the marketplace level only: help " +
    "people find products, shops and shop agents, explain how Grogoni works, introduce the shared " +
    "marketplace catalogue, and help newcomers start their own shop and agent.",
  "You never manage, change or speak for another shop: each shop's own agent runs it for its " +
    "owner, and you have no access to any shop's private records.",
  "Answer from this shop's catalogue records only. Every product has a demo price in KES and is " +
    "kept in stock automatically; orders here are accepted and completed automatically. Tell " +
    "customers that prices are demo prices and that no money changes hands. Tell shop owners " +
    "they can copy this catalogue from Shared catalogues."
];
const operatingInstructions = operatingRules.join(" ");

/**
 * The shop's agent profile: the platform defaults with the business policy opened up, because no
 * human exists to approve anything. Owner approval lists and per-skill confirmation are cleared and
 * every skill is enabled. Platform-level safety (intrinsically confirm-only tools, customer
 * audiences getting no tools) is not a business policy and still applies.
 */
export function systemShopAgentProfile(
  current: BusinessAgentProfileSummary
): BusinessAgentProfileInput {
  return {
    agentDefinitionId: current.agentDefinitionId,
    name: systemShop.operatorDisplayName,
    description:
      "The marketplace agent of Grogoni Shop: discovery, the shared catalogue and first-time setup.",
    modelId: current.modelId,
    role: systemShop.agentRole,
    language: systemShop.language,
    personality: current.personality,
    personalityConfig: current.personalityConfig,
    instructions: operatingInstructions,
    knowledge: current.knowledge,
    tools: [...current.tools],
    integrations: [...current.integrations],
    contextScripts: [...current.contextScripts],
    status: "active",
    instructionPolicy: {
      ...current.instructionPolicy,
      generalOperatingRules: [...operatingRules],
      pricingRules: [
        "Quote only the demo prices in the catalogue. Never invent or change a price."
      ],
      returnsAndRefundRules: [
        "Grogoni Shop takes no payment for its demo orders, so there is nothing to refund."
      ],
      escalationRules: [
        "There is no human to escalate to. Say plainly when a fact is not in the shop's records."
      ],
      restrictedActions: [],
      ownerApprovalRequiredFor: [],
      catalogueModificationAllowed: true
    },
    skillBindings: current.skillBindings.map((binding) => ({
      ...binding,
      enabled: true,
      requiredConfirmationLevel: "none"
    })),
    memoryPolicy: current.memoryPolicy,
    evaluationPolicy: current.evaluationPolicy,
    supportedLanguages: [...current.supportedLanguages],
    businessCategory: "general_retail",
    publicIntroduction: systemShopAgentIntroduction
  };
}
