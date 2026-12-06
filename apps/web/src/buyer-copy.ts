import { shopHubLanguage, type ShopHubLanguage } from "./shop-hub-copy";

/**
 * The buyer's words (customer canvas, docs/commerce/buyer-home.md), in English and Swahili. The
 * language follows the same choice as the seller side (shopHubLanguage).
 */
const en = {
  home: {
    title: "Your shopping",
    again: "Order again",
    againHint: (shop: string, extra: number) =>
      extra > 0
        ? `Your last basket from ${shop} and ${extra} more`
        : `Your last basket from ${shop}`,
    gone: "not available now",
    addAll: (count: number) =>
      count === 1 ? "Add 1 item to the basket" : `Add ${count} items to the basket`,
    added: "Added to your basket.",
    shops: "Your shops",
    orders: (count: number) => (count === 1 ? "1 order" : `${count} orders`),
    open: "Open",
    owe: "You owe",
    oweLine: (shop: string, invoice: string) => `${shop} · ${invoice}`,
    nothing: "Your shops and last basket appear here after your first order."
  },
  usual: {
    title: "Your usual here",
    add: (name: string) => `Add ${name}`
  }
};

const sw: typeof en = {
  home: {
    title: "Manunuzi yako",
    again: "Nunua tena",
    againHint: (shop: string, extra: number) =>
      extra > 0
        ? `Kikapu chako cha mwisho kutoka ${shop} na mengine ${extra}`
        : `Kikapu chako cha mwisho kutoka ${shop}`,
    gone: "haipo sasa",
    addAll: (count: number) =>
      count === 1 ? "Weka bidhaa 1 kikapuni" : `Weka bidhaa ${count} kikapuni`,
    added: "Imewekwa kikapuni.",
    shops: "Maduka yako",
    orders: (count: number) => (count === 1 ? "oda 1" : `oda ${count}`),
    open: "Fungua",
    owe: "Unadaiwa",
    oweLine: (shop: string, invoice: string) => `${shop} · ${invoice}`,
    nothing: "Maduka yako na kikapu chako cha mwisho vitaonekana hapa baada ya oda yako ya kwanza."
  },
  usual: {
    title: "Unachochukua kawaida hapa",
    add: (name: string) => `Ongeza ${name}`
  }
};

export type BuyerCopy = typeof en;

export function buyerCopy(language: ShopHubLanguage = shopHubLanguage()): BuyerCopy {
  return language === "sw" ? sw : en;
}
