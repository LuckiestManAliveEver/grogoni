import { agentRoles, type SokoAgent } from "./soko-icons";

// Named agents (docs/frontend/soko-design-system.md, "Agents and their personalities").
//
// Daftari, Msemaji and Stoo are names and voices over the shop's existing jobs and tools, not new
// actors: every permission stays the job's or tool's own (docs/agents/delegated-authority.md), so
// a personality changes words and looks, never what may be done.

export type SokoAgentJob = "answer" | "stock" | "customers" | "invoices";

/** Which agent does each job in Kazi's "Add a helper" sheet. */
export const agentForJob: Record<SokoAgentJob, SokoAgent> = {
  answer: "duets",
  stock: "instinct",
  customers: "dots",
  invoices: "dots"
};

const toolModuleAgent: Record<string, SokoAgent> = {
  // Stoo watches the stock: products, receipts, suppliers and what to order.
  product: "instinct",
  products: "instinct",
  receipt: "instinct",
  procurement: "instinct",
  supplier: "instinct",
  suppliers: "instinct",
  stock: "instinct",
  document_import: "instinct",
  // Msemaji talks: messages, SMS, the storefront and checkout, the marketplace.
  messaging: "duets",
  sms: "duets",
  commerce: "duets",
  catalogue: "duets",
  // Daftari keeps the book: customers, invoices, payments, reports, deliveries.
  customer: "dots",
  invoice: "dots",
  invoices: "dots",
  payment: "dots",
  payments: "dots",
  reports: "dots",
  pages: "dots",
  logistics: "dots",
  workspace: "dots",
  notifications: "dots"
};

/** The agent that did (or asks to do) a job, from its tool name; the book-keeper when unknown. */
export function agentForTool(toolName: string | null | undefined): SokoAgent {
  if (!toolName) return "dots";
  return toolModuleAgent[toolName.split(".", 1)[0] ?? ""] ?? "dots";
}

export type SokoAgentLanguage = "en" | "sw";

/** Name and role line, e.g. "Stoo · Anaangalia bidhaa". */
export function agentLabel(agent: SokoAgent, language: SokoAgentLanguage): string {
  return `${agentRoles[agent].name} · ${agentRoles[agent].role[language]}`;
}

/** How each agent sounds in one line, for profiles and the hire sheet. */
export const agentVoice: Record<SokoAgent, Record<SokoAgentLanguage, string>> = {
  dots: { en: "Calm and exact with numbers.", sw: "Mtulivu, makini na hesabu." },
  duets: { en: "Warm and quick with customers.", sw: "Mchangamfu na mwepesi na wateja." },
  instinct: {
    en: "Brief, and sees shortages early.",
    sw: "Mfupi wa maneno, huona upungufu mapema."
  }
};
