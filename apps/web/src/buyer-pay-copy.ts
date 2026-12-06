import { shopHubLanguage, type ShopHubLanguage } from "./shop-hub-copy";

/** The buyer's orders and paying them (BuyerHome.tsx, BuyerPayPanel.tsx): kept apart from
 * buyer-copy, which the chat loads for every owner, because only the Nunua screens use it. */
const en = {
  orders: {
    title: "Your orders",
    status: {
      requested: "Waiting for the shop",
      accepted: "Accepted",
      completed: "Done",
      rejected: "Declined",
      cancelled: "Cancelled"
    } as Record<string, string>,
    left: (amount: string) => `${amount} to pay`,
    paid: "Paid",
    pay: "Pay",
    close: "Close"
  },
  order: {
    open: "Open",
    steps: {
      placed: "Ordered",
      accepted: "Shop accepted",
      paid: "Paid",
      delivered: "Delivered"
    } as Record<string, string>,
    ended: {
      rejected: "The shop declined this order.",
      cancelled: "This order was cancelled."
    } as Record<string, string>,
    items: "Items",
    total: "Total",
    paidWith: (method: string, reference: string | null) =>
      reference ? `${method} · ${reference}` : method,
    methods: {
      mpesa: "M-Pesa",
      cash: "Cash",
      mobile_money_manual: "Mobile money",
      bank_transfer: "Bank",
      card_manual: "Card",
      other_manual: "Other"
    } as Record<string, string>,
    reorder: "Order these again",
    reordered: "Added to your basket.",
    print: "Print the receipt"
  },
  link: {
    title: (shop: string) => `Pay ${shop}`,
    order: (invoice: string) => `Order ${invoice}`,
    gone: "This pay link is not valid any more. Ask the shop for a new one."
  },
  pay: {
    title: (shop: string) => `Pay ${shop}`,
    balance: "To pay",
    waiting: "The shop has not accepted the order yet. You can pay by M-Pesa once it does.",
    phone: "M-Pesa number",
    mpesa: (amount: string) => `Pay ${amount} with M-Pesa`,
    check: "Check your phone and enter your M-Pesa PIN.",
    paid: (receipt: string | null) => (receipt ? `Paid. M-Pesa ${receipt}.` : "Paid."),
    failed: "The payment did not go through.",
    manualTill: (number: string) => `Pay with M-Pesa: Buy Goods, till ${number}.`,
    manualPaybill: (number: string, account: string | null) =>
      account
        ? `Pay with M-Pesa: Paybill ${number}, account ${account}.`
        : `Pay with M-Pesa: Paybill ${number}.`,
    manualNote: "The shop marks it paid when the money arrives.",
    onDelivery: "I'll pay when it arrives",
    onDeliveryChosen: "You will pay when the order arrives.",
    later: "Ask to pay later",
    laterBy: (days: number) => `Pay by (up to ${days} days)`,
    laterAsked: (status: string, date: string) =>
      status === "approved"
        ? `The shop agreed: pay by ${date}.`
        : status === "declined"
          ? "The shop asked for payment now."
          : `Asked to pay by ${date}. Waiting for the shop.`,
    nothing: "This order is paid."
  }
};

const sw: typeof en = {
  orders: {
    title: "Oda zako",
    status: {
      requested: "Inasubiri duka",
      accepted: "Imekubaliwa",
      completed: "Imekamilika",
      rejected: "Imekataliwa",
      cancelled: "Imeghairiwa"
    } as Record<string, string>,
    left: (amount: string) => `${amount} ya kulipa`,
    paid: "Imelipwa",
    pay: "Lipa",
    close: "Funga"
  },
  order: {
    open: "Fungua",
    steps: {
      placed: "Umeagiza",
      accepted: "Duka limekubali",
      paid: "Imelipwa",
      delivered: "Imefika"
    } as Record<string, string>,
    ended: { rejected: "Duka limekataa oda hii.", cancelled: "Oda hii imeghairiwa." } as Record<
      string,
      string
    >,
    items: "Bidhaa",
    total: "Jumla",
    paidWith: (method: string, reference: string | null) =>
      reference ? `${method} · ${reference}` : method,
    methods: {
      mpesa: "M-Pesa",
      cash: "Pesa taslimu",
      mobile_money_manual: "Pesa ya simu",
      bank_transfer: "Benki",
      card_manual: "Kadi",
      other_manual: "Nyingine"
    } as Record<string, string>,
    reorder: "Agiza hizi tena",
    reordered: "Zimewekwa kikapuni.",
    print: "Chapisha risiti"
  },
  link: {
    title: (shop: string) => `Lipa ${shop}`,
    order: (invoice: string) => `Oda ${invoice}`,
    gone: "Kiungo hiki cha kulipa hakifanyi kazi tena. Omba duka kingine."
  },
  pay: {
    title: (shop: string) => `Lipa ${shop}`,
    balance: "Ya kulipa",
    waiting: "Duka bado halijakubali oda. Utaweza kulipa kwa M-Pesa likishakubali.",
    phone: "Namba ya M-Pesa",
    mpesa: (amount: string) => `Lipa ${amount} kwa M-Pesa`,
    check: "Angalia simu yako na uweke PIN ya M-Pesa.",
    paid: (receipt: string | null) => (receipt ? `Imelipwa. M-Pesa ${receipt}.` : "Imelipwa."),
    failed: "Malipo hayakufaulu.",
    manualTill: (number: string) => `Lipa kwa M-Pesa: Buy Goods, till ${number}.`,
    manualPaybill: (number: string, account: string | null) =>
      account
        ? `Lipa kwa M-Pesa: Paybill ${number}, akaunti ${account}.`
        : `Lipa kwa M-Pesa: Paybill ${number}.`,
    manualNote: "Duka litaweka kuwa imelipwa pesa ikifika.",
    onDelivery: "Nitalipa nikipokea",
    onDeliveryChosen: "Utalipa oda ikifika.",
    later: "Omba kulipa baadaye",
    laterBy: (days: number) => `Lipa kufikia (hadi siku ${days})`,
    laterAsked: (status: string, date: string) =>
      status === "approved"
        ? `Duka limekubali: lipa kufikia ${date}.`
        : status === "declined"
          ? "Duka limeomba ulipe sasa."
          : `Umeomba kulipa kufikia ${date}. Inasubiri duka.`,
    nothing: "Oda hii imelipwa."
  }
};

export function buyerPayCopy(language: ShopHubLanguage = shopHubLanguage()) {
  return language === "sw" ? sw : en;
}
