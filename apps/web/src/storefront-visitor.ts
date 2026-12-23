/** The anonymous visitor id a storefront session is opened under, kept on this device. */
export function readStorefrontVisitorId(): string {
  const storageKey = "grogoni.storefront-visitor.v1";
  const stored = localStorage.getItem(storageKey)?.trim();
  if (stored) return stored;
  const visitorId =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `visitor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(storageKey, visitorId);
  return visitorId;
}
