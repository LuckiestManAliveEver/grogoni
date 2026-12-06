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
  order: {
    title: (shop: string) => `Order this from ${shop}?`,
    less: (name: string) => `One less ${name}`,
    more: (name: string) => `One more ${name}`,
    gone: "out of stock",
    noPrice: "price to confirm",
    instead: (name: string) => `Take ${name} instead`,
    total: "Total",
    add: "Add to basket",
    added: "In your basket. Pay when you are ready.",
    dismiss: "Hide",
    listen: "Turn my voice note into an order",
    listening: "Listening…",
    voiceFailed: "The voice note could not be turned into text."
  },
  basket: {
    title: "Basket",
    count: (items: number, shops: number) =>
      `${items === 1 ? "1 item" : `${items} items`} from ${shops === 1 ? "1 shop" : `${shops} shops`}`,
    contacts: "From your contacts",
    eachShop: "Each shop gets its own order and delivers it.",
    subtotal: "Subtotal",
    total: "Total",
    knownTotal: "Known total",
    priceLater: "Price on request",
    remove: (name: string) => `Remove ${name} from the basket`,
    checkout: "Send the orders",
    checkingOut: "Sending…"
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
  order: {
    title: (shop: string) => `Agiza hii kutoka ${shop}?`,
    less: (name: string) => `Punguza ${name} moja`,
    more: (name: string) => `Ongeza ${name} moja`,
    gone: "imeisha",
    noPrice: "bei bado",
    instead: (name: string) => `Chukua ${name} badala yake`,
    total: "Jumla",
    add: "Weka kikapuni",
    added: "Iko kikapuni. Lipa ukiwa tayari.",
    dismiss: "Ficha",
    listen: "Geuza sauti yangu kuwa oda",
    listening: "Inasikiliza…",
    voiceFailed: "Sauti haikuweza kugeuzwa kuwa maandishi."
  },
  basket: {
    title: "Kikapu",
    count: (items: number, shops: number) =>
      `${items === 1 ? "Bidhaa 1" : `Bidhaa ${items}`} kutoka ${shops === 1 ? "duka 1" : `maduka ${shops}`}`,
    contacts: "Kutoka kwa watu wako",
    eachShop: "Kila duka linapata oda yake na kuileta.",
    subtotal: "Jumla ndogo",
    total: "Jumla",
    knownTotal: "Jumla inayojulikana",
    priceLater: "Bei utaambiwa",
    remove: (name: string) => `Ondoa ${name} kikapuni`,
    checkout: "Tuma oda",
    checkingOut: "Inatuma…"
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
