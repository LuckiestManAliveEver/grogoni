import type { ConversationMessageContent } from "@grogoni/shared-types";

// Grogoni Home's "trace" affordance (hidden by default, toggled by the header's capability-trace
// button): names the real capability that produced a generated card, instead of the mockup's
// scripted stand-in text. Content types with no capability behind them (plain text, confirmation
// prompts, the owner-controls menu) intentionally return null and show no trace.
const capabilityTraceLabels: Partial<Record<ConversationMessageContent["type"], string>> = {
  "product-capture-progress": "product.capture",
  "status-broadcast": "messaging.broadcast",
  "unified-checkout": "commerce.checkout",
  "product-management": "product.update",
  "supplier-management": "supplier.update",
  "customer-management": "customer.update",
  "invoice-management": "invoice.draft",
  "payment-management": "payment.record",
  "import-management": "document_import.confirm",
  "logistics-management": "logistics.update_status"
};
export function capabilityTraceLabel(
  content: ConversationMessageContent | undefined
): string | null {
  if (content === undefined) return null;
  return capabilityTraceLabels[content.type] ?? null;
}
