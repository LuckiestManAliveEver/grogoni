import {
  createMarketplaceProposal,
  type RuntimeToolName,
  type RuntimeToolProposal
} from "@grogoni/tool-core";
import type { RuntimePlannedAction } from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2-error.js";
import { isSystemShopBusinessId } from "../system-shop/catalogue.js";
import type { AgentRuntimeDomainDeps } from "./domain-deps.js";

/**
 * Marketplace requests in a shop agent's turn: recognised before the owner's own records are
 * looked at (so "list products from the marketplace" is never the shop's own list), a copy
 * resolved to exact products before the owner is asked to confirm it, and answers in words that
 * can be read aloud. No model is needed for any of it.
 */
export function marketplaceProposalForTurn(input: {
  message: string;
  plannedStep?: unknown;
  portableSkill?: unknown;
  channelDelegation?: unknown;
  voiceEvidenceOnly?: boolean | undefined;
  regeneration?: boolean | undefined;
}): RuntimeToolProposal | null {
  if (
    input.plannedStep !== undefined ||
    input.portableSkill !== undefined ||
    // A customer on WhatsApp talks to this shop, not to the marketplace.
    input.channelDelegation !== undefined ||
    input.voiceEvidenceOnly === true
  )
    return null;
  return createMarketplaceProposal(input.message);
}

/**
 * The proposal with the exact shop and, for a copy, the exact products, whoever proposed it
 * (parser or model). A shop nobody knows or that does not share is answered, not an error.
 */
export async function resolveMarketAction<P extends RuntimeToolProposal>(
  deps: Pick<AgentRuntimeDomainDeps, "prepareMarketAction">,
  input: { sessionId: string | null; businessId: string; now: Date },
  proposal: P
): Promise<P> {
  const { toolName } = proposal;
  if (
    (toolName !== "catalogue.marketplace.import" &&
      toolName !== "catalogue.marketplace.products") ||
    !proposal.validation.ok ||
    deps.prepareMarketAction === undefined
  )
    return proposal;
  try {
    const { language } = proposal.input;
    return {
      ...proposal,
      input: {
        ...(await deps.prepareMarketAction({ ...input, toolName, values: proposal.input })),
        ...(language === "sw" ? { language } : {})
      }
    };
  } catch (error) {
    if (!(error instanceof Cp2Error) || error.statusCode >= 500 || error.statusCode === 401)
      throw error;
    return { ...proposal, validation: { ok: false, errors: [error.message] } };
  }
}

const isMarketplaceTool = (toolName: RuntimeToolName) =>
  toolName.startsWith("catalogue.marketplace.");
const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> => item !== null && typeof item === "object"
      )
    : [];
const named = (names: readonly string[], swahili: boolean, limit = 8) =>
  names.length <= limit
    ? names.join(", ")
    : `${names.slice(0, limit).join(", ")} ${swahili ? "na" : "and"} ${names.length - limit} ${swahili ? "zaidi" : "more"}`;

/** "Copy 3 products from Kwa Mama into your shop?": what a Confirm tap will do, in words. */
export function marketplaceConfirmation(plan: RuntimePlannedAction): string | null {
  if (plan.toolName !== "catalogue.marketplace.import") return null;
  const names = Array.isArray(plan.input.productNames) ? plan.input.productNames.map(String) : [];
  const source = typeof plan.input.sourceName === "string" ? plan.input.sourceName : "";
  if (names.length === 0 || source === "") return null;
  const remaining = Number(plan.input.remaining) || 0;
  if (plan.input.language === "sw")
    return [
      `Ninakili bidhaa ${names.length} kutoka ${source === "the market list" ? "orodha ya soko" : source}: ${named(names, true)}.`,
      "Idadi itaanza na sifuri. Gusa Confirm ili ziongezwe kwenye duka lako.",
      ...(remaining > 0 ? [`Zitabaki ${remaining}; sema tena baadaye kuzinakili.`] : [])
    ].join(" ");
  return [
    `Copy ${names.length} ${names.length === 1 ? "product" : "products"} from ${source}: ${named(names, false)}.`,
    "Stock starts at zero. Tap Confirm to add them to your shop.",
    ...(remaining > 0 ? [`${remaining} more will be left; ask again to copy them.`] : [])
  ].join(" ");
}

/** The answer to a marketplace tool's result, or null when it is not one. */
export function marketplaceReply(
  toolName: RuntimeToolName,
  input: Record<string, unknown>,
  result: unknown
): string | null {
  if (!isMarketplaceTool(toolName) || !Array.isArray(result)) return null;
  const swahili = input.language === "sw";
  const rows = records(result);
  const text = (value: unknown) => String(value ?? "");
  if (toolName === "catalogue.marketplace.search") {
    const lists = rows.filter((row) => row.sourceKind === "seed");
    const shops = rows.filter((row) => row.sourceKind !== "seed");
    const count = (row: Record<string, unknown>) =>
      swahili
        ? `bidhaa ${text(row.productCount)}`
        : `${text(row.productCount)} ${row.productCount === 1 ? "product" : "products"}`;
    const line = (row: Record<string, unknown>) =>
      `• ${text(row.businessName)}: ${count(row)}${
        row.canCopy ? (swahili ? ", unaweza kunakili" : ", can be copied") : ""
      }`;
    const exampleShop = shops.find((row) => !isSystemShopBusinessId(text(row.businessId)));
    const example = exampleShop === undefined ? null : text(exampleShop.businessName);
    return [
      shops.length === 0
        ? swahili
          ? "Sijapata duka lingine sokoni."
          : "I found no other shops in the marketplace."
        : swahili
          ? `Maduka sokoni: ${shops.length}.`
          : `${shops.length} ${shops.length === 1 ? "shop" : "shops"} in the marketplace:`,
      ...shops.slice(0, 20).map(line),
      ...(shops.length > 20
        ? [swahili ? `na ${shops.length - 20} zaidi.` : `and ${shops.length - 20} more.`]
        : []),
      ...(lists.length === 0
        ? []
        : [
            swahili
              ? `Orodha ya soko ina ${count(lists[0]!)} unazoweza kunakili dukani kwako.`
              : `The market list has ${count(lists[0]!)} you can copy into your shop.`
          ]),
      ...(example === null
        ? []
        : [
            swahili
              ? `Sema "${example} wanauza nini" au "nakili sukari kutoka sokoni".`
              : `Say "what does ${example} sell" or "copy sugar from the market list".`
          ])
    ].join("\n");
  }
  if (toolName === "catalogue.marketplace.products") {
    const search = typeof input.search === "string" ? input.search.trim() : "";
    if (rows.length === 0)
      return swahili
        ? search === ""
          ? "Hakuna bidhaa hapo kwa sasa."
          : `Sijapata "${search}" sokoni.`
        : search === ""
          ? "There is nothing for sale there right now."
          : `I found no "${search}" in the marketplace.`;
    const shown = rows.slice(0, 10);
    return [
      swahili
        ? `Bidhaa sokoni${search === "" ? "" : ` za "${search}"`}:`
        : `In the marketplace${search === "" ? "" : ` for "${search}"`}:`,
      ...shown.map((row) => {
        const price =
          typeof row.sellingPrice === "number"
            ? `KES ${row.sellingPrice.toLocaleString("en-KE")}`
            : swahili
              ? "haina bei"
              : "no price";
        return `• ${text(row.name)}: ${price}, ${text(row.shopName)}`;
      }),
      ...(rows.length > shown.length
        ? [
            swahili
              ? `na ${rows.length - shown.length} zaidi.`
              : `and ${rows.length - shown.length} more.`
          ]
        : []),
      ...(shown.some((row) => row.canCopy)
        ? [
            swahili
              ? 'Kuweka moja dukani kwako, sema "nakili" na jina lake "kutoka sokoni".'
              : 'To add one to your own shop, say "copy", its name, then "from the market list" or the shop\'s name.'
          ]
        : [])
    ].join("\n");
  }
  const names = rows.map((row) => text(row.name));
  return swahili
    ? `Tayari. Bidhaa ${names.length} ziko dukani kwako: ${named(names, true)}. Weka idadi na bei kabla ya kuuza.`
    : `Done. ${names.length} ${names.length === 1 ? "product is" : "products are"} in your shop: ${named(names, false)}. Set how many you have and your price before you sell.`;
}
