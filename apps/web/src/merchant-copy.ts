import { shopHubLanguage, type ShopHubLanguage } from "./shop-hub-copy";

// English and Swahili chrome for the merchant shell: the bottom bar, Leo (today), Kazi (the
// helpers' jobs), adding a helper, the Duka quick jobs and the plain-words settings. Follows the
// device language like the Shop Hub (shop-hub-copy.ts). See docs/frontend/frontend.md, "Merchant
// bottom bar".

const en = {
  tabs: {
    label: "Main",
    leo: "Today",
    kazi: "Jobs",
    duka: "Shop",
    mimi: "Me"
  },
  leo: {
    greeting: { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" },
    today: "Today",
    sales: "Sales",
    orders: "Orders",
    draftOrders: (count: number) =>
      count === 1 ? "1 order is not confirmed" : `${count} orders are not confirmed`,
    acceptedOrders: (count: number) =>
      count === 1 ? "1 accepted order to hand over" : `${count} accepted orders to hand over`,
    acceptedOrdersHint: "Confirm the sale once it is paid and collected.",
    lowStock: (count: number) =>
      count === 1 ? "1 product is running out" : `${count} products are running out`,
    confirm: "Confirm",
    waitingChats: (count: number) =>
      count === 1
        ? "1 customer is waiting for a reply"
        : `${count} customers are waiting for a reply`,
    openChat: "Open",
    restock: "Restock",
    fullReport: "See the full report",
    waitingForYou: (count: number) =>
      count === 1 ? "1 thing is waiting for you" : `${count} things are waiting for you`,
    nothingWaiting: "Nothing is waiting for you.",
    approvals: (count: number) =>
      count === 1 ? "Your helper is asking you" : `Your helper is asking you ${count} things`,
    approvalsHint: "Allow or refuse in Jobs",
    review: "Review",
    sellNow: "Sell now",
    photoProduct: "Photograph a product",
    loading: "Loading today…",
    away: {
      title: "While you were away",
      answered: "customers answered",
      newOrders: "new orders",
      paid: "paid",
      summary: (answered: number, unconfirmed: number) =>
        [
          answered > 0
            ? `Your helper answered ${answered === 1 ? "1 customer" : `${answered} customers`}.`
            : "",
          unconfirmed > 0
            ? `${unconfirmed === 1 ? "1 new order is" : `${unconfirmed} new orders are`} waiting for you to confirm.`
            : ""
        ]
          .filter(Boolean)
          .join(" ")
    }
  },
  offer: {
    title: "Send an offer",
    hint: "To the customers it fits, on the channel each one uses",
    who: "Who should hear it?",
    bought: "Bought",
    anyProduct: "Any product",
    within: (days: number) => `in the last ${days} days`,
    owes: "Owe money",
    lapsed: "Stopped buying (30+ days)",
    message: "Offer",
    placeholder: "Unga 2kg at 140 this week only",
    nobody: "No customer fits these choices yet.",
    willReach: (count: number) =>
      count === 1 ? "1 customer will get it" : `${count} customers will get it`,
    unreachable: (count: number) => `${count} with no phone or chat are left out`,
    overLimit: (count: number, limit: number) =>
      `${count} more left out: one offer reaches at most ${limit}`,
    send: (count: number) => `Send to ${count}`,
    sending: "Sending…",
    sent: (sent: number, failed: number) =>
      failed > 0 ? `Sent to ${sent}. ${failed} did not go through.` : `Sent to ${sent}.`,
    failed: "The offer could not be sent.",
    channels: {
      whatsapp: "WhatsApp",
      telegram: "Telegram",
      native_sms: "SMS",
      sms: "SMS",
      grogoni: "Grogoni chat"
    } as Record<string, string>
  },
  helper: {
    title: "Your helper suggests",
    dismiss: "Hide",
    listen: "Turn the voice note into text",
    listening: "Listening…",
    voiceFailed: "The voice note could not be turned into text.",
    left: (count: number) => (count <= 0 ? "out of stock" : `only ${count} left`),
    less: (name: string) => `One less ${name}`,
    more: (name: string) => `One more ${name}`,
    total: "Total",
    useReply: "Use this reply",
    makeOrder: "Make the order",
    payLink: "Confirm and send a pay link",
    payLinkReply: (invoice: string, total: string, url: string) =>
      `Order ${invoice}: ${total}. Pay by M-Pesa here: ${url}`,
    orderMade: (number: string) =>
      `Order ${number} made as a draft. Confirm it when the customer agrees.`.replace("  ", " ")
  },
  credit: {
    asks: (name: string, days: number, amount: string) =>
      `${name} asks to pay ${amount} in ${days === 1 ? "1 day" : `${days} days`}`,
    someone: "A customer",
    firstTime: "First time asking to pay later",
    record: (onTime: number, approved: number) => `Paid on time ${onTime} of ${approved} times`,
    overdue: (count: number) =>
      count === 1 ? "1 unpaid and overdue" : `${count} unpaid and overdue`,
    allow: "Allow",
    decline: "Decline politely",
    allowed: "Allowed.",
    declined: "Declined."
  },
  customer: {
    open: "Open",
    title: "Customer",
    since: (date: string) => `customer since ${date}`,
    perMonth: "in the last 30 days",
    usualDay: "usually buys",
    noUsualDay: "no usual day yet",
    owes: "owes",
    remembers: "Your helper remembers",
    buysOften: (items: string) => `Buys ${items} most often`,
    notes: "Your notes",
    editNotes: "Edit what it remembers",
    saveNotes: "Save",
    payLater: "Pay later",
    noRequests: "Has not asked to pay later.",
    status: { pending: "Waiting for you", approved: "Allowed", declined: "Declined" },
    weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    back: "Back to customers"
  },
  pages: {
    title: "Your pages",
    intro: "Pages your helpers made for you. Each one is a link that opens without the app.",
    make: "Make a page",
    priceList: "Price list",
    priceListNote: "Your shop's link, for customers to order",
    open: "Open",
    share: "Share",
    copy: "Copy link",
    copied: "Link copied.",
    newLink: "New link",
    stop: "Stop sharing",
    shared: "Shared",
    notShared: "Not shared",
    linkOnce: "Here is the link. Share it now: for safety it is only shown once.",
    making: "Making…",
    empty: "No pages yet. Ask Daftari for a weekly report, or Stoo for a stock count.",
    noNames: "Pages show totals and counts only, never a customer's name.",
    opens: (count: number) => (count === 1 ? "opened once" : `opened ${count} times`),
    failed: "That did not work. Try again."
  },
  stock: {
    open: "Add stock",
    title: "Add stock",
    intro: "Let's start with your stock. Where is it now?",
    say: { title: "Just say it", note: "“I have ten bags of sugar, eight packets of flour…”" },
    gallery: { title: "Photos", note: "Shelves, receipts, price lists" },
    records: { title: "Your records", note: "Excel, Sheets, a list from another app" },
    shop: { title: "Another shop", note: "Copy a list a shop has shared" },
    market: { title: "Market list", note: "Common items, ready to pick" },
    sayDraft: "I have ",
    dots: "Daftari: “I'll check everything first. Nothing is added until you say Yes.”",
    back: "Back",
    recordsPick: "Choose a file",
    recordsHint: "CSV, Excel or a list exported from another app.",
    recordsReading: "Reading your file…",
    copyNote: "Copies start with no price and a count of 0. Your prices are yours to set.",
    noMarket: "The market list is not available right now.",
    groups: {
      all: "All",
      food: "Food",
      cleaning: "Cleaning",
      personal: "Personal care",
      electrical: "Electrical",
      general: "Other"
    },
    groupsLabel: "Show a category",
    copyGroup: (count: number, group: string) => `Copy all ${count} in ${group}`,
    copying: (done: number, total: number) => `Copying ${done} of ${total}…`,
    copyPrices: "Copy their prices too",
    copyPricesNote: "Your prices are yours: leave this off to set your own.",
    copiedCount: (count: number) => `${count} items added. Say your real counts and prices next.`,
    usualPrice: (low: number, high: number) =>
      low === high ? `Usually KSh ${low}` : `Usually KSh ${low}–${high}`,
    ask: {
      title: "Ask a shop for its list",
      hint: "A shop you buy from or know can share its stock list with you. They decide.",
      label: "Shop address",
      placeholder: "name@grogoni.com",
      button: "Omba · Ask",
      sent: (name: string) => `Sent. ${name} will see your request.`,
      already: (name: string) => `${name} already shares its list. Find it above.`
    }
  },
  live: {
    title: "Live",
    callTitle: "Live call",
    withHelper: "A customer is talking with your helper",
    onCallWithHelper: "A customer is on a call with your helper",
    onCallWithYou: "You are on a call with the customer",
    spokenToCustomer: "Your replies are read aloud to the customer.",
    withYou: "You are talking with the customer",
    customer: "Customer",
    helper: "Helper",
    shop: "You",
    speaking: "Speaking",
    listening: "You, listening",
    talking: "You, talking",
    listen: "Sikiliza · Listen",
    mute: "Nyamazisha · Mute",
    takeOver: "Nichukue · Take over",
    handBack: "Rudisha · Hand back",
    replyLabel: "Your reply",
    speak: "Ongea · Speak",
    speakDone: "Tuma sauti · Send what I said",
    speakOpening: "Opening the microphone…",
    speakNow: "Speak now, then tap again to send.",
    speakSending: "Sending what you said…",
    replyPlaceholder: "Andika jibu…",
    send: "Tuma · Send",
    paused: (time: string) =>
      `Your helper is quiet for this customer until ${time}, or until you hand back.`,
    failed: "That did not go through. Try again."
  },
  brain: {
    title: (name: string) => `Akili · which brain should ${name} use?`,
    hint: "Pick one. You can change it any time.",
    chosen: "Chosen",
    thinks: "Thinks things through",
    photos: "Reads photos and receipts",
    languages: "Kiswahili, English and more",
    everyday: "Everyday replies",
    included: "Included with Grogoni",
    youPay: "You pay for this one",
    needsInternet: "Needs internet",
    shopComputer: "Runs on your shop's computer",
    save: "Hifadhi · Save",
    saving: "Checking the brain…",
    saved: (name: string) => `Your helper now uses ${name}.`,
    payNote: "This brain is paid by your shop. Saving it means you accept that cost.",
    none: "No other brains are set up on Grogoni yet."
  },
  voiceCallsOff: "Calls are off for now. You can talk at your market counter.",
  helperCard: {
    role: "Your shop helper",
    message: "Ujumbe · Message",
    call: "Piga simu · Call",
    hear: "Sikia sauti · Hear voice",
    stop: "Simamisha · Stop",
    sample: "Sawa sawa! Niachie wateja. I'll look after your customers.",
    languages: "Kiswahili · English"
  },
  modelKey: {
    title: "Your own model key",
    intro:
      "Your helpers use Grogoni's model. If you have an OpenRouter account, you can add your own key so your shop's chats run on your account instead. You pay OpenRouter for them.",
    off: "Off · your shop uses Grogoni's model",
    on: (hint: string) => `On · chats run on your OpenRouter key (…${hint})`,
    saved: (hint: string) => `Key saved (…${hint}), not in use`,
    label: "OpenRouter key",
    replaceLabel: "New key (leave empty to keep the saved one)",
    placeholder: "sk-or-…",
    use: "Use my key",
    save: "Save key",
    remove: "Remove key",
    locked: "The key is locked on our server and never shown again, not even to you.",
    savedNote: "Saved.",
    removedNote: "Key removed. Your shop uses Grogoni's model.",
    paused: {
      rejected:
        "Paused · OpenRouter refused the key. Chats run on Grogoni's model until you save it again.",
      out_of_credit:
        "Paused · the key ran out of credit or hit its limit. Chats run on Grogoni's model until you save it again."
    },
    checking: "Checking the key with OpenRouter…",
    spend: (used: string, limit: string | null, reset: string | null) =>
      limit === null
        ? `Spent this month: ${used}. No spending limit on this key.`
        : `Spent this month: ${used} · limit ${limit}${reset ? ` (${reset})` : ""}.`,
    setLimit: "Set a spending limit on OpenRouter",
    spendUnknown: "OpenRouter did not say what this key has spent."
  },
  contacts: {
    open: "Contact book",
    title: "Contact book",
    summary: (count: number) => `Your people, shops and helpers · ${count}`,
    search: "Say or type a name…",
    searchLabel: "Search contacts",
    back: "Back to chats",
    filterLabel: "Show",
    filter: { all: "All", person: "People", business: "Businesses", helper: "Helpers" },
    kind: { person: "Person", business: "Business", helper: "Helper" },
    fromPhone: "From your phone",
    hasChat: "Open the chat",
    helperOpens: "Opens your assistant chat",
    lettersLabel: "Jump to a letter",
    none: "No one matches that name.",
    room: {
      start: "Start a shop room",
      title: "Shop room",
      intro: "One chat for your staff, suppliers and helpers.",
      name: "Room name",
      defaultName: "Shop room",
      pick: "From your contacts",
      pickNone: "No contacts yet. Add a number below.",
      number: "Or add a phone number or email",
      addNumber: "Add",
      helpers: "Add Daftari, Msemaji and Stoo",
      helpersNote: "They read the room and ask you before acting.",
      create: "Create the room",
      creating: "Creating…",
      needsMember: "Choose at least one person or add the helpers.",
      added: (names: string) => `In the room: ${names}.`,
      helpersIn: "Daftari, Msemaji and Stoo are in the room.",
      notAdded: (name: string) => `${name} could not be added`,
      open: "Open the room",
      failed: "The room could not be created.",
      reason: (code: string | null): string =>
        code === "recipient_not_found"
          ? "not on Grogoni yet, or not someone you can add"
          : code === "conversation_not_found"
            ? "that chat is no longer available"
            : "something went wrong, try again"
    }
  },
  inbox: {
    importantFirst: "Important first",
    newestFirst: "Newest first",
    sortLabel: "Sort chats",
    intent: {
      order: "Wants to buy",
      payment: "About a payment",
      question: "Asking",
      chat: ""
    }
  },
  // Today: the contact book and the messages on one home (TodayInbox.tsx).
  today: {
    people: "Saved on your phone",
    contactBook: "Contacts",
    messages: "Messages",
    assistantRole: "Your assistant",
    buyerAssistantRole: "Your shopping assistant",
    newMessage: "Start a new message",
    noMessages: "No messages yet",
    allMessages: (count: number) => `See all ${count} messages`,
    openAllMessages: "All messages",
    unread: (count: number) => (count === 1 ? "1 unread message" : `${count} unread messages`)
  },
  kazi: {
    title: "Helpers at work",
    waiting: "Waiting for you",
    working: "Working",
    done: "Done today",
    blocked: "Could not finish",
    earlier: "Earlier work",
    teamTitle: "Team work",
    teamTask: "Shop task",
    teamUnavailable: "Team work could not load.",
    teamCounts: (done: number, blocked: number) =>
      `${done} completed · ${blocked} could not finish`,
    workingUnavailable: "Working jobs could not load. Try again.",
    allow: "Allow",
    refuse: "Refuse",
    open: "Open",
    stop: "Stop",
    stopLabel: (title: string) => `Stop: ${title}`,
    empty: "Your helpers have no jobs yet. Ask in chat, or add a helper below.",
    loading: "Loading jobs…",
    loadFailed: "Jobs could not load.",
    retry: "Try again",
    addHelper: "Add a helper",
    reminder: "Reminder",
    replying: "Writing a reply",
    workingOn: (text: string) => `Working on: ${text}`,
    allowed: "Allowed. Your helper did it.",
    refused: "Refused. Nothing was changed.",
    stopped: "Stopped.",
    everyStep: "Every step",
    stepsTitle: "Every step today",
    stepsEmpty: "No steps yet today.",
    stepState: {
      done: "Done",
      working: "Working",
      waiting: "Needs your yes",
      blocked: "Stopped"
    },
    nothingChangedYet: "Nothing in the shop has changed yet.",
    tools: "Tools and permissions",
    toolsIntro: "Choose what each helper may do without asking you first.",
    toolYes: "Yes",
    toolAsk: "Ask",
    toolNo: "No",
    toolLocked: "Always asks",
    toolYesNote: (days: number) => `Without asking, for ${days} days`,
    toolLockedWhy:
      "Money, messages to people and supplier orders always wait for you. No turns a tool off: the helper will not use it at all.",
    toolsOwnerOnly: "Only the owner or a manager can change these.",
    toolsSaved: "Saved.",
    toolsNone: "Nothing to change here: every tool this helper uses asks you first."
  },
  receipt: {
    back: "Back",
    done: "Done",
    undone: "Undone",
    whatChanged: "What changed",
    noChanges: "Nothing in your shop changed.",
    created: "Added",
    removed: "Removed",
    undo: "Undo",
    undoing: "Undoing…",
    undoneNote: "This was undone. Your shop is back as it was.",
    notUndoable: "This cannot be undone here.",
    openChat: "Open the chat",
    youAsked: "Asked",
    outsideAsked: (name: string) => `${name}, an outside agent, asked`,
    helperSaid: "Helper said",
    field: {
      record: "Record",
      name: "Name",
      unit: "Unit",
      quantity: "Stock",
      buyingPrice: "Buying price",
      sellingPrice: "Selling price",
      total: "Total",
      phone: "Phone",
      email: "Email",
      notes: "Notes"
    } as Record<string, string>
  },
  hire: {
    title: "What do you need help with?",
    intro: "Pick one job. You can add more later.",
    willDo: "Will do",
    willAsk: "Always asks you first",
    discountLabel: "Biggest discount without asking (%)",
    days: "For how many days",
    start: "Start the job",
    saving: "Starting…",
    started: (job: string) => `${job} is on. Your helper will do it without asking each time.`,
    alreadyOn: "On",
    asksFirst: "Payments, messages to people and deletions always wait for you.",
    jobs: {
      answer: {
        title: "Answer customers",
        does: ["Replies with prices and stock", "Takes orders and drafts invoices"],
        asks: "Never gives credit without asking"
      },
      stock: {
        title: "Keep stock records",
        does: ["Updates products and stock counts", "Reads supplier receipts"],
        asks: "Never deletes a product"
      },
      customers: {
        title: "Keep customer records",
        does: ["Adds new customers", "Updates phone numbers and notes"],
        asks: "Never messages a customer without asking"
      },
      invoices: {
        title: "Prepare invoices",
        does: ["Drafts invoices from orders"],
        asks: "Never records a payment without asking"
      }
    }
  },
  duka: {
    quickJobs: "Quick jobs",
    sell: "Sell",
    sellHint: "Make a sale",
    products: "Products",
    productsHint: "Products & stock",
    money: "Money",
    moneyHint: "Payments & invoices",
    people: "Customers",
    peopleHint: "Customers & suppliers",
    deliveries: "Deliveries",
    deliveriesHint: "Send orders",
    report: "Report",
    reportHint: "How business is going",
    moreTools: "More tools",
    /** The seller canvas's shop card (docs/frontend/frontend.md, "Seller canvas", PR 4). */
    canvasTitle: "Your shop"
  },
  /** The seller canvas's shop session (docs/frontend/frontend.md, "Seller canvas", PR 7). */
  session: {
    title: "A shop session",
    intro:
      "Run the shop hands-free. Your helpers keep working; anything they send to a customer is read to you first.",
    howLong: "How long?",
    open: "Until I say “funga”",
    shift: "An 8-hour shift",
    day: "24 hours",
    hour: "1 hour",
    start: "Start the session",
    running: "Session running",
    endsAt: (time: string) => `Ends at ${time}`,
    untilYouSay: "Until you say “funga”",
    end: "End the session",
    unavailable: "Clear your message, then start the session."
  },
  mimi: {
    /** The seller canvas's settings card (docs/frontend/frontend.md, "Seller canvas", PR 4). */
    canvasTitle: "Your settings",
    allSettings: "All settings",
    myHelper: "My helper",
    shop: "Shop",
    account: "Account",
    forDevelopers: "For developers",
    forDevelopersHint: "Behaviour details, model templates, AI providers, runtime and files",
    shortcuts: "Go to",
    messageHistory: "Message history",
    browseMarketplace: "Browse marketplace",
    askBeforePrices: "Ask me before changing products or prices",
    answerWhenBusy: "Answer customers for me",
    discountWithoutAsking: "Give discounts without asking me",
    saved: "Saved.",
    saving: "Saving…"
  },
  firstRun: {
    question: "What brings you here today?",
    changeAnytime: "You can change this any time.",
    buy: "Buy",
    buyHint: "Find goods across all shops",
    sell: "Sell",
    sellHint: "Open your shop in a minute",
    work: "Work at a shop",
    workHint: "A shop owner invited me",
    otherWays: "Other ways to use Grogoni"
  }
};

const sw: typeof en = {
  tabs: {
    label: "Kuu",
    leo: "Leo",
    kazi: "Kazi",
    duka: "Duka",
    mimi: "Mimi"
  },
  leo: {
    greeting: {
      morning: "Habari ya asubuhi",
      afternoon: "Habari ya mchana",
      evening: "Habari ya jioni"
    },
    today: "Leo",
    sales: "Mauzo",
    orders: "Oda",
    draftOrders: (count: number) =>
      count === 1 ? "Oda 1 haijathibitishwa" : `Oda ${count} hazijathibitishwa`,
    acceptedOrders: (count: number) =>
      count === 1 ? "Oda 1 uliyokubali haijakabidhiwa" : `Oda ${count} ulizokubali hazijakabidhiwa`,
    acceptedOrdersHint: "Thibitisha mauzo ikishalipwa na kuchukuliwa.",
    lowStock: (count: number) =>
      count === 1 ? "Bidhaa 1 inakaribia kuisha" : `Bidhaa ${count} zinakaribia kuisha`,
    confirm: "Thibitisha",
    waitingChats: (count: number) =>
      count === 1 ? "Mteja 1 anasubiri jibu" : `Wateja ${count} wanasubiri jibu`,
    openChat: "Fungua",
    restock: "Agiza",
    fullReport: "Ona ripoti yote",
    waitingForYou: (count: number) =>
      count === 1 ? "Jambo 1 linakusubiri" : `Mambo ${count} yanakusubiri`,
    nothingWaiting: "Hakuna kinachokusubiri.",
    approvals: (count: number) =>
      count === 1 ? "Msaidizi wako anakuuliza" : `Msaidizi wako anakuuliza mambo ${count}`,
    approvalsHint: "Ruhusu au kataa kwenye Kazi",
    review: "Ona",
    sellNow: "Uza sasa",
    photoProduct: "Piga picha bidhaa",
    loading: "Inapakia leo…",
    away: {
      title: "Ukiwa mbali",
      answered: "wateja wamejibiwa",
      newOrders: "oda mpya",
      paid: "imelipwa",
      summary: (answered: number, unconfirmed: number) =>
        [
          answered > 0
            ? `Msaidizi amejibu ${answered === 1 ? "mteja 1" : `wateja ${answered}`}.`
            : "",
          unconfirmed > 0
            ? `${unconfirmed === 1 ? "Oda 1 mpya inasubiri" : `Oda ${unconfirmed} mpya zinasubiri`} uthibitishe.`
            : ""
        ]
          .filter(Boolean)
          .join(" ")
    }
  },
  offer: {
    title: "Tuma ofa",
    hint: "Kwa wateja wanaoifaa, kupitia njia anayotumia kila mmoja",
    who: "Nani aisikie?",
    bought: "Walinunua",
    anyProduct: "Bidhaa yoyote",
    within: (days: number) => `ndani ya siku ${days}`,
    owes: "Wanadaiwa",
    lapsed: "Wameacha kununua (siku 30+)",
    message: "Ofa",
    placeholder: "Unga 2kg kwa 140 wiki hii tu",
    nobody: "Bado hakuna mteja anayefaa chaguo hizi.",
    willReach: (count: number) => (count === 1 ? "Mteja 1 ataipata" : `Wateja ${count} wataipata`),
    unreachable: (count: number) => `${count} wasio na simu wala chat wameachwa`,
    overLimit: (count: number, limit: number) =>
      `${count} zaidi wameachwa: ofa moja hufikia ${limit} tu`,
    send: (count: number) => `Tuma kwa ${count}`,
    sending: "Inatuma…",
    sent: (sent: number, failed: number) =>
      failed > 0 ? `Imetumwa kwa ${sent}. ${failed} haikufika.` : `Imetumwa kwa ${sent}.`,
    failed: "Ofa haikuweza kutumwa.",
    channels: {
      whatsapp: "WhatsApp",
      telegram: "Telegram",
      native_sms: "SMS",
      sms: "SMS",
      grogoni: "Chat ya Grogoni"
    } as Record<string, string>
  },
  helper: {
    title: "Msaidizi anapendekeza",
    dismiss: "Ficha",
    listen: "Geuza sauti kuwa maandishi",
    listening: "Anasikiliza…",
    voiceFailed: "Sauti haikuweza kugeuzwa kuwa maandishi.",
    left: (count: number) => (count <= 0 ? "imeisha" : `zimebaki ${count} tu`),
    less: (name: string) => `Punguza ${name}`,
    more: (name: string) => `Ongeza ${name}`,
    total: "Jumla",
    useReply: "Tumia jibu hili",
    makeOrder: "Tengeneza oda",
    payLink: "Thibitisha, tuma kiungo cha kulipa",
    payLinkReply: (invoice: string, total: string, url: string) =>
      `Oda ${invoice}: ${total}. Lipa kwa M-Pesa hapa: ${url}`,
    orderMade: (number: string) =>
      `Oda ${number} imetengenezwa, haijathibitishwa. Ithibitishe mteja akikubali.`.replace(
        "  ",
        " "
      )
  },
  credit: {
    asks: (name: string, days: number, amount: string) =>
      `${name} anaomba mkopo wa ${amount} kwa siku ${days}`,
    someone: "Mteja",
    firstTime: "Mara ya kwanza kuomba mkopo",
    record: (onTime: number, approved: number) =>
      `Amelipa kwa wakati mara ${onTime} kati ya ${approved}`,
    overdue: (count: number) => `Deni ${count} limepita siku ya kulipa`,
    allow: "Ruhusu",
    decline: "Kataa kwa upole",
    allowed: "Umeruhusu.",
    declined: "Umekataa."
  },
  customer: {
    open: "Fungua",
    title: "Mteja",
    since: (date: string) => `mteja tangu ${date}`,
    perMonth: "siku 30 zilizopita",
    usualDay: "hununua",
    noUsualDay: "hana siku maalum bado",
    owes: "deni",
    remembers: "Msaidizi anakumbuka",
    buysOften: (items: string) => `Hununua ${items} mara nyingi`,
    notes: "Maelezo yako",
    editNotes: "Rekebisha anachokumbuka",
    saveNotes: "Hifadhi",
    payLater: "Mkopo",
    noRequests: "Hajawahi kuomba mkopo.",
    status: { pending: "Inakusubiri", approved: "Imeruhusiwa", declined: "Imekataliwa" },
    weekdays: ["Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi"],
    back: "Rudi kwa wateja"
  },
  pages: {
    title: "Kurasa zako",
    intro:
      "Kurasa ambazo wasaidizi wako wamekutengenezea. Kila moja ni kiungo kinachofunguka bila app.",
    make: "Tengeneza ukurasa",
    priceList: "Orodha ya bei",
    priceListNote: "Kiungo cha duka lako, wateja waagize",
    open: "Fungua",
    share: "Tuma",
    copy: "Nakili kiungo",
    copied: "Kiungo kimenakiliwa.",
    newLink: "Kiungo kipya",
    stop: "Acha kushiriki",
    shared: "Kinashirikiwa",
    notShared: "Hakishirikiwi",
    linkOnce: "Kiungo hiki hapa. Kitume sasa: kwa usalama kinaonyeshwa mara moja tu.",
    making: "Inatengeneza…",
    empty: "Hakuna kurasa bado. Mwombe Daftari ripoti ya wiki, au Stoo hesabu ya stock.",
    noNames: "Kurasa zinaonyesha jumla na idadi tu, kamwe si jina la mteja.",
    opens: (count: number) => (count === 1 ? "imefunguliwa mara 1" : `imefunguliwa mara ${count}`),
    failed: "Haikufanikiwa. Jaribu tena."
  },
  stock: {
    open: "Ongeza bidhaa",
    title: "Ongeza bidhaa",
    intro: "Tuanze na bidhaa zako — zinatoka wapi?",
    say: { title: "Sema tu", note: "“Nina sukari bags kumi, unga pakiti nane…”" },
    gallery: { title: "Picha", note: "Rafu, risiti, orodha za bei" },
    records: { title: "Daftari lako", note: "Excel, Sheets, orodha kutoka app nyingine" },
    shop: { title: "Duka lingine", note: "Nakili orodha ambayo duka limeshiriki" },
    market: { title: "Orodha ya Soko", note: "Bidhaa za kawaida, tayari kuchagua" },
    sayDraft: "Nina ",
    dots: "Daftari: “Nitakagua kila kitu kwanza. Hakuna kinachoongezwa hadi useme Ndiyo.”",
    back: "Rudi",
    recordsPick: "Chagua faili",
    recordsHint: "CSV, Excel au orodha kutoka app nyingine.",
    recordsReading: "Inasoma faili lako…",
    copyNote: "Nakala huanza bila bei na idadi 0. Bei zako ni zako — weka mwenyewe.",
    noMarket: "Orodha ya Soko haipatikani sasa hivi.",
    groups: {
      all: "Wote",
      food: "Vyakula",
      cleaning: "Usafi",
      personal: "Huduma binafsi",
      electrical: "Umeme",
      general: "Vingine"
    },
    groupsLabel: "Onyesha aina",
    copyGroup: (count: number, group: string) => `Nakili zote ${count} za ${group}`,
    copying: (done: number, total: number) => `Inanakili ${done} kati ya ${total}…`,
    copyPrices: "Nakili bei zao pia",
    copyPricesNote: "Bei zako ni zako: acha hii ili uweke zako mwenyewe.",
    copiedCount: (count: number) => `Bidhaa ${count} zimeongezwa. Sema idadi na bei zako sasa.`,
    usualPrice: (low: number, high: number) =>
      low === high ? `Kawaida KSh ${low}` : `Kawaida KSh ${low}–${high}`,
    ask: {
      title: "Omba duka orodha yake",
      hint: "Duka unalonunua kwalo au unalolijua linaweza kukushirikisha orodha yake. Wao huamua.",
      label: "Anwani ya duka",
      placeholder: "jina@grogoni.com",
      button: "Omba",
      sent: (name: string) => `Imetumwa. ${name} wataona ombi lako.`,
      already: (name: string) => `${name} tayari wanashiriki orodha yao. Itafute hapo juu.`
    }
  },
  live: {
    title: "Moja kwa moja",
    callTitle: "Simu moja kwa moja",
    withHelper: "Mteja anaongea na msaidizi wako",
    onCallWithHelper: "Mteja yuko kwenye simu na msaidizi wako",
    onCallWithYou: "Uko kwenye simu na mteja",
    spokenToCustomer: "Majibu yako yanasomwa kwa sauti kwa mteja.",
    withYou: "Unaongea na mteja",
    customer: "Mteja",
    helper: "Msaidizi",
    shop: "Wewe",
    speaking: "Anaongea",
    listening: "Wewe, unasikiliza",
    talking: "Wewe, unaongea",
    listen: "Sikiliza",
    mute: "Nyamazisha",
    takeOver: "Nichukue",
    handBack: "Rudisha",
    replyLabel: "Jibu lako",
    speak: "Ongea",
    speakDone: "Tuma sauti",
    speakOpening: "Tunafungua maikrofoni…",
    speakNow: "Ongea sasa, kisha gusa tena kutuma.",
    speakSending: "Tunatuma ulichosema…",
    replyPlaceholder: "Andika jibu…",
    send: "Tuma",
    paused: (time: string) =>
      `Msaidizi amenyamaza kwa mteja huyu hadi ${time}, au hadi umrudishie.`,
    failed: "Haikufaulu. Jaribu tena."
  },
  brain: {
    title: (name: string) => `Akili · ${name} atumie akili ipi?`,
    hint: "Chagua moja. Unaweza kubadilisha wakati wowote.",
    chosen: "Imechaguliwa",
    thinks: "Hufikiri kwa kina",
    photos: "Husoma picha na risiti",
    languages: "Kiswahili, Kiingereza na zaidi",
    everyday: "Majibu ya kila siku",
    included: "Imo ndani ya Grogoni",
    youPay: "Unalipia hii",
    needsInternet: "Inahitaji intaneti",
    shopComputer: "Inaendeshwa kwenye kompyuta ya duka lako",
    save: "Hifadhi",
    saving: "Tunakagua akili…",
    saved: (name: string) => `Msaidizi wako sasa anatumia ${name}.`,
    payNote: "Akili hii inalipiwa na duka lako. Ukihifadhi, unakubali gharama hiyo.",
    none: "Hakuna akili nyingine iliyowekwa kwenye Grogoni bado."
  },
  voiceCallsOff: "Simu zimezimwa kwa sasa. Unaweza kuongea dukani kwako sokoni.",
  helperCard: {
    role: "Msaidizi wa duka lako",
    message: "Ujumbe",
    call: "Piga simu",
    hear: "Sikia sauti",
    stop: "Simamisha",
    sample: "Sawa sawa! Niachie wateja.",
    languages: "Kiswahili · English"
  },
  modelKey: {
    title: "Ufunguo wako wa akili",
    intro:
      "Wasaidizi wako wanatumia akili ya Grogoni. Ukiwa na akaunti ya OpenRouter, unaweza kuweka ufunguo wako ili mazungumzo ya duka lako yatumie akaunti yako. Utailipa OpenRouter.",
    off: "Imezimwa · duka lako linatumia akili ya Grogoni",
    on: (hint: string) => `Imewashwa · mazungumzo yanatumia ufunguo wako (…${hint})`,
    saved: (hint: string) => `Ufunguo umehifadhiwa (…${hint}), hautumiki`,
    label: "Ufunguo wa OpenRouter",
    replaceLabel: "Ufunguo mpya (acha tupu kubaki na uliohifadhiwa)",
    placeholder: "sk-or-…",
    use: "Tumia ufunguo wangu",
    save: "Hifadhi ufunguo",
    remove: "Ondoa ufunguo",
    locked: "Ufunguo unafungiwa kwenye seva yetu na hauonyeshwi tena, hata kwako.",
    savedNote: "Imehifadhiwa.",
    removedNote: "Ufunguo umeondolewa. Duka lako linatumia akili ya Grogoni.",
    paused: {
      rejected:
        "Imesimamishwa · OpenRouter imekataa ufunguo. Mazungumzo yanatumia akili ya Grogoni hadi uuhifadhi tena.",
      out_of_credit:
        "Imesimamishwa · ufunguo umeishiwa au umefika kikomo. Mazungumzo yanatumia akili ya Grogoni hadi uuhifadhi tena."
    },
    checking: "Tunakagua ufunguo na OpenRouter…",
    spend: (used: string, limit: string | null, reset: string | null) =>
      limit === null
        ? `Matumizi mwezi huu: ${used}. Ufunguo huu hauna kikomo cha matumizi.`
        : `Matumizi mwezi huu: ${used} · kikomo ${limit}${reset ? ` (${reset})` : ""}.`,
    setLimit: "Weka kikomo cha matumizi kwenye OpenRouter",
    spendUnknown: "OpenRouter haikusema matumizi ya ufunguo huu."
  },
  contacts: {
    open: "Daftari la anwani",
    title: "Daftari la anwani",
    summary: (count: number) => `Watu wako, maduka na wasaidizi · ${count}`,
    search: "Sema au andika jina…",
    searchLabel: "Tafuta anwani",
    back: "Rudi kwenye mazungumzo",
    filterLabel: "Onyesha",
    filter: { all: "Wote", person: "Watu", business: "Biashara", helper: "Wasaidizi" },
    kind: { person: "Mtu", business: "Biashara", helper: "Msaidizi" },
    fromPhone: "Kutoka simu yako",
    hasChat: "Fungua mazungumzo",
    helperOpens: "Hufungua mazungumzo na msaidizi wako",
    lettersLabel: "Ruka kwa herufi",
    none: "Hakuna jina linalolingana.",
    room: {
      start: "Anzisha chumba cha duka",
      title: "Chumba cha duka",
      intro: "Mazungumzo moja kwa wafanyakazi, wasambazaji na wasaidizi wako.",
      name: "Jina la chumba",
      defaultName: "Chumba cha duka",
      pick: "Kutoka anwani zako",
      pickNone: "Hakuna anwani bado. Ongeza namba hapa chini.",
      number: "Au ongeza namba ya simu au barua pepe",
      addNumber: "Ongeza",
      helpers: "Ongeza Daftari, Msemaji na Stoo",
      helpersNote: "Wanasoma chumba na hukuuliza kabla ya kufanya kitu.",
      create: "Unda chumba",
      creating: "Inaunda…",
      needsMember: "Chagua angalau mtu mmoja au ongeza wasaidizi.",
      added: (names: string) => `Chumbani: ${names}.`,
      helpersIn: "Daftari, Msemaji na Stoo wako chumbani.",
      notAdded: (name: string) => `${name} hakuweza kuongezwa`,
      open: "Fungua chumba",
      failed: "Chumba hakikuweza kuundwa.",
      reason: (code: string | null) =>
        code === "recipient_not_found"
          ? "hayuko Grogoni bado, au huwezi kumwongeza"
          : code === "conversation_not_found"
            ? "mazungumzo hayo hayapatikani tena"
            : "kuna tatizo, jaribu tena"
    }
  },
  inbox: {
    importantFirst: "Muhimu kwanza",
    newestFirst: "Mpya kwanza",
    sortLabel: "Panga mazungumzo",
    intent: {
      order: "Anataka kununua",
      payment: "Kuhusu malipo",
      question: "Anauliza",
      chat: ""
    }
  },
  today: {
    people: "Waliohifadhiwa kwenye simu",
    contactBook: "Anwani",
    messages: "Ujumbe",
    assistantRole: "Msaidizi wako",
    buyerAssistantRole: "Msaidizi wako wa ununuzi",
    newMessage: "Anza ujumbe mpya",
    noMessages: "Hakuna ujumbe bado",
    allMessages: (count: number) => `Ona ujumbe wote ${count}`,
    openAllMessages: "Ujumbe wote",
    unread: (count: number) => (count === 1 ? "Ujumbe 1 haujasomwa" : `Ujumbe ${count} haujasomwa`)
  },
  kazi: {
    title: "Wasaidizi kazini",
    waiting: "Inakusubiri",
    working: "Inaendelea",
    done: "Imekamilika leo",
    blocked: "Haikukamilika",
    earlier: "Kazi za awali",
    teamTitle: "Kazi za timu",
    teamTask: "Kazi ya duka",
    teamUnavailable: "Kazi za timu hazikuweza kupakia.",
    teamCounts: (done: number, blocked: number) =>
      `${done} zimekamilika · ${blocked} hazikukamilika`,
    workingUnavailable: "Kazi zinazoendelea hazikuweza kupakia. Jaribu tena.",
    allow: "Ruhusu",
    refuse: "Kataa",
    open: "Ona",
    stop: "Simamisha",
    stopLabel: (title: string) => `Simamisha: ${title}`,
    empty: "Wasaidizi wako hawana kazi bado. Uliza kwenye chat, au ongeza msaidizi hapa chini.",
    loading: "Kazi zinapakia…",
    loadFailed: "Kazi hazikuweza kupakia.",
    retry: "Jaribu tena",
    addHelper: "Ongeza msaidizi",
    reminder: "Kikumbusho",
    replying: "Anaandika jibu",
    workingOn: (text: string) => `Anashughulikia: ${text}`,
    allowed: "Umeruhusu. Msaidizi amefanya.",
    refused: "Umekataa. Hakuna kilichobadilishwa.",
    stopped: "Imesimamishwa.",
    everyStep: "Kila hatua",
    stepsTitle: "Kila hatua leo",
    stepsEmpty: "Hakuna hatua leo bado.",
    stepState: {
      done: "Imekamilika",
      working: "Inafanya kazi",
      waiting: "Inasubiri ruhusa yako",
      blocked: "Imesimama"
    },
    nothingChangedYet: "Hakuna kilichobadilishwa dukani bado.",
    tools: "Zana na ruhusa",
    toolsIntro: "Chagua kile kila msaidizi anaweza kufanya bila kukuuliza kwanza.",
    toolYes: "Ndiyo",
    toolAsk: "Uliza",
    toolNo: "Hapana",
    toolLocked: "Huuliza kila mara",
    toolYesNote: (days: number) => `Bila kuuliza, kwa siku ${days}`,
    toolLockedWhy:
      "Pesa, ujumbe kwa watu na oda za wasambazaji husubiri wewe kila mara. Hapana huzima zana: msaidizi hataitumia kabisa.",
    toolsOwnerOnly: "Mwenye duka au meneja pekee anaweza kubadilisha haya.",
    toolsSaved: "Imehifadhiwa.",
    toolsNone: "Hakuna cha kubadilisha hapa: kila zana ya msaidizi huyu hukuuliza kwanza."
  },
  receipt: {
    back: "Rudi",
    done: "Imekamilika",
    undone: "Imerudishwa",
    whatChanged: "Kilichobadilika",
    noChanges: "Hakuna kilichobadilika dukani.",
    created: "Imeongezwa",
    removed: "Imeondolewa",
    undo: "Rudisha",
    undoing: "Inarudisha…",
    undoneNote: "Hii imerudishwa. Duka lako liko kama lilivyokuwa.",
    notUndoable: "Hii haiwezi kurudishwa hapa.",
    openChat: "Fungua mazungumzo",
    youAsked: "Ombi",
    outsideAsked: (name: string) => `${name}, msaidizi wa nje, anaomba`,
    helperSaid: "Msaidizi alisema",
    field: {
      record: "Rekodi",
      name: "Jina",
      unit: "Kipimo",
      quantity: "Stoo",
      buyingPrice: "Bei ya kununua",
      sellingPrice: "Bei ya kuuza",
      total: "Jumla",
      phone: "Simu",
      email: "Barua pepe",
      notes: "Maelezo"
    }
  },
  hire: {
    title: "Unahitaji msaada na nini?",
    intro: "Chagua kazi moja. Unaweza kuongeza zaidi baadaye.",
    willDo: "Atafanya",
    willAsk: "Atakuuliza kwanza",
    discountLabel: "Punguzo kubwa zaidi bila kukuuliza (%)",
    days: "Kwa siku ngapi",
    start: "Anza kazi",
    saving: "Inaanza…",
    started: (job: string) => `${job} imewashwa. Msaidizi atafanya bila kukuuliza kila mara.`,
    alreadyOn: "Imewashwa",
    asksFirst: "Malipo, ujumbe kwa watu na kufuta vitu vinakusubiri wewe kila mara.",
    jobs: {
      answer: {
        title: "Jibu wateja",
        does: ["Anajibu bei na stoo", "Anaandika oda na ankara"],
        asks: "Hatoi mkopo bila kukuuliza"
      },
      stock: {
        title: "Fuatilia stoo",
        does: ["Anasasisha bidhaa na idadi ya stoo", "Anasoma risiti za wasambazaji"],
        asks: "Hafuti bidhaa"
      },
      customers: {
        title: "Andika wateja",
        does: ["Anaongeza wateja wapya", "Anasasisha simu na maelezo"],
        asks: "Hamtumii mteja ujumbe bila kukuuliza"
      },
      invoices: {
        title: "Andaa ankara",
        does: ["Anaandaa ankara kutoka kwa oda"],
        asks: "Haandiki malipo bila kukuuliza"
      }
    }
  },
  duka: {
    quickJobs: "Kazi za haraka",
    sell: "Uza",
    sellHint: "Fanya mauzo",
    products: "Bidhaa",
    productsHint: "Bidhaa na stoo",
    money: "Pesa",
    moneyHint: "Malipo na ankara",
    people: "Watu",
    peopleHint: "Wateja na wasambazaji",
    deliveries: "Usafirishaji",
    deliveriesHint: "Tuma oda",
    report: "Ripoti",
    reportHint: "Biashara inaendeleaje",
    moreTools: "Zana zaidi",
    canvasTitle: "Duka lako"
  },
  session: {
    title: "Kikao cha duka",
    intro:
      "Endesha duka bila kushika simu. Wasaidizi wako wanaendelea na kazi; chochote watakachomtumia mteja kitasomwa kwako kwanza.",
    howLong: "Kitadumu muda gani?",
    open: "Mpaka niseme “funga”",
    shift: "Zamu ya saa 8",
    day: "Saa 24",
    hour: "Saa 1",
    start: "Anza kikao",
    running: "Kikao kiko hai",
    endsAt: (time: string) => `Kinaisha saa ${time}`,
    untilYouSay: "Mpaka useme “funga”",
    end: "Funga kikao",
    unavailable: "Futa ujumbe wako, kisha uanze kikao."
  },
  mimi: {
    canvasTitle: "Mipangilio yako",
    allSettings: "Mipangilio yote",
    myHelper: "Msaidizi wangu",
    shop: "Duka",
    account: "Akaunti",
    forDevelopers: "Kwa wataalamu",
    forDevelopersHint: "Tabia kwa undani, violezo, watoa AI, mfumo na faili",
    shortcuts: "Nenda",
    messageHistory: "Historia ya ujumbe",
    browseMarketplace: "Tazama soko",
    askBeforePrices: "Niulize kabla ya kubadilisha bidhaa au bei",
    answerWhenBusy: "Jibu wateja kwa niaba yangu",
    discountWithoutAsking: "Toa punguzo bila kuniuliza",
    saved: "Imehifadhiwa.",
    saving: "Inahifadhi…"
  },
  firstRun: {
    question: "Unakuja kufanya nini leo?",
    changeAnytime: "Unaweza kubadilisha wakati wowote.",
    buy: "Kununua",
    buyHint: "Tafuta bidhaa kwa maduka yote",
    sell: "Kuuza",
    sellHint: "Fungua duka lako kwa dakika moja",
    work: "Kufanya kazi kwa duka",
    workHint: "Nimealikwa na mwenye duka",
    otherWays: "Njia nyingine za kutumia Grogoni"
  }
};

export type MerchantCopy = typeof en;
export type MerchantLanguage = ShopHubLanguage;

export function merchantLanguage(): MerchantLanguage {
  return shopHubLanguage();
}

export function merchantCopy(language: MerchantLanguage = merchantLanguage()): MerchantCopy {
  return language === "sw" ? sw : en;
}

export function greetingFor(copy: MerchantCopy, now: Date = new Date()): string {
  const hour = now.getHours();
  return hour < 12
    ? copy.leo.greeting.morning
    : hour < 17
      ? copy.leo.greeting.afternoon
      : copy.leo.greeting.evening;
}
