import type { RuntimeToolDefinition, RuntimeToolName } from "../contracts/runtime.js";

// Shop pages (docs/commerce/shop-pages.md). Making one shares a public link, so it always asks
// the owner first (not delegable) and needs business:write; the shop-pages domain also checks
// report:read.
export const pagesRuntimeTools = {
  "pages.make": {
    name: "pages.make",
    hub: { module: "insights", label: { en: "Make a shop page", sw: "Tengeneza ukurasa" } },
    description:
      "Make a shareable shop page: a weekly report (totals only) or a stock count. Its link opens without the app.",
    risk: "medium",
    requiresConfirmation: true,
    readOnly: false,
    requiredPermission: "business:write",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          required: true,
          description: "weekly-report or stock-count."
        }
      }
    },
    mcpExposable: false
  }
} satisfies Partial<Record<RuntimeToolName, RuntimeToolDefinition>>;
