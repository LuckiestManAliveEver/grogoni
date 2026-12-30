/**
 * This visitor's open storefront sessions, by shop. Opening one ends the visitor's earlier session
 * with that shop, so the market and the chat (tagged shops) share them.
 */
export const storefrontSessions = new Map<string, Promise<string>>();
