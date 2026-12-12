import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent
} from "react";

import { liveHostLanguage, ownerLiveHostCopy } from "./live-host-copy";
import { Surface } from "@grogoni/ui";

import { routes } from "./routes";
import { navigateToBrowserUrl } from "./browser-navigation";

import { useAsyncActions } from "./hooks/useAsyncActions";

import { AuthenticationActionMessage } from "./AuthenticationActionMessage";

import {
  type PublicCustomerCareRequestResponse,
  type PublicOrderResponse,
  type PublicStorefrontMessageResponse,
  type PublicStorefrontProductSummary,
  type PublicStorefrontSessionResponse,
  type PublicStorefrontSummary,
  type StorefrontCareRequestType,
  type StorefrontCartItem,
  type StorefrontChatMessage,
  type StorefrontCheckoutDetails,
  type StorefrontCrmNote,
  chatAttachmentAccept
} from "./grogoni-application-shared";

import { postJson, getJson } from "./api-helpers";
import { formatMoney, formatCareRequestType } from "./formatters";
import { createStorefrontUrl } from "./grogoniid-and-storefront";
import { StorefrontAgentMandate, storefrontMandateHasDetail } from "./StorefrontAgentMandate";

import { findBestByName, hasUseVerb, tokenizeSearchText } from "./agent-command-engine";
import { getErrorMessage } from "./chat-message-plumbing";
import { useVoiceInput } from "./hooks/useVoiceInput";
import { useStorefrontVoice } from "./hooks/useStorefrontVoice";
import { useStorefrontCall } from "./hooks/useStorefrontCall";
import { StorefrontCallBar } from "./StorefrontCallBar";
import { useStorefrontConversation } from "./hooks/useStorefrontConversation";
import { useReadAloud } from "./hooks/useReadAloud";
import { ReadAloudButton } from "./ReadAloudButton";

import { useInstallPrompt } from "./misc-browser-utils";

import { ShopSign } from "./ShopSign";
import { useBuyerHome } from "./BuyerHome";
import { buyerCopy } from "./buyer-copy";
import { readCachedAuthSession } from "./auth-bootstrap";
import { appRouteModuleKeys, loadLazyModuleWithRecovery } from "./lazy-module-recovery";

// The live host feed and its video client load only when a buyer taps Watch live.
const LiveHostFeed = lazy(() =>
  loadLazyModuleWithRecovery(appRouteModuleKeys.liveHostFeed, () => import("./LiveHostFeed"))
);

export function PublicStorefrontChat(props: { agentId: string; productId?: string | null }) {
  const installPrompt = useInstallPrompt();
  const { isPending, runAction } = useAsyncActions();
  const [visitorId] = useState(readStorefrontVisitorId);
  const [capabilityToken, setCapabilityToken] = useState("");
  const [storefront, setStorefront] = useState<PublicStorefrontSummary | null>(null);
  const [messages, setMessages] = useState<StorefrontChatMessage[]>([]);
  const [cart, setCart] = useState<StorefrontCartItem[]>([]);
  const [crmNotes, setCrmNotes] = useState<StorefrontCrmNote[]>([]);
  const [draft, setDraft] = useState("");
  useStorefrontConversation({ agentId: props.agentId, capabilityToken, setMessages });
  const voice = useStorefrontVoice(props.agentId, capabilityToken);
  const readAloud = useReadAloud(voice.environment);
  const voiceInput = useVoiceInput(
    (text) => {
      if (text.trim())
        setDraft((current) => [current.trim(), text.trim()].filter(Boolean).join(" "));
    },
    { server: voice.server, post: voice.post }
  );
  const call = useStorefrontCall({
    agentId: props.agentId,
    capabilityToken,
    post: voice.post,
    environment: voice.environment,
    messages,
    busy: isPending("storefront-message"),
    send: (text) => void sendMessage(text),
    names: [storefront?.businessName]
  });
  const [receiptProductId, setReceiptProductId] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [careNotesOpen, setCareNotesOpen] = useState(true);
  const [careRequestType, setCareRequestType] = useState<StorefrontCareRequestType | null>(null);
  const [checkoutDetails, setCheckoutDetails] = useState<StorefrontCheckoutDetails>({
    name: "",
    phone: "",
    note: ""
  });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const storefrontFileInputRef = useRef<HTMLInputElement | null>(null);
  const openedProductInAppRef = useRef(false);

  useEffect(() => {
    let isActive = true;

    setStatus("loading");
    setError("");
    Promise.all([
      getJson<PublicStorefrontSummary>(`/public/storefronts/${encodeURIComponent(props.agentId)}`),
      postJson<PublicStorefrontSessionResponse>(
        `/public/storefronts/${encodeURIComponent(props.agentId)}/sessions`,
        { visitorId, displayName: null }
      )
    ])
      .then(([nextStorefront, session]) => {
        if (!isActive) {
          return;
        }

        setStorefront(nextStorefront);
        setCapabilityToken(session.capabilityToken);
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (!isActive) {
          return;
        }

        setError(getErrorMessage(caught));
        setStatus("error");
      });

    return () => {
      isActive = false;
    };
  }, [props.agentId, visitorId]);

  const products = storefront?.products ?? [];
  const activeProduct =
    props.productId === null || props.productId === undefined
      ? null
      : (products.find((product) => product.id === props.productId) ?? null);
  const availableProducts = products.filter((product) => product.available);
  // What a signed-in buyer usually takes here (docs/commerce/buyer-home.md), one tap each.
  const buyerHome = useBuyerHome(readCachedAuthSession() !== null);
  const usualCopy = buyerCopy().usual;
  const usualProducts =
    buyerHome?.shops
      .find((shop) => shop.agentId === props.agentId || shop.agentId === storefront?.agentId)
      ?.usualItems.flatMap((item) => {
        const product = availableProducts.find((candidate) => candidate.id === item.productId);
        return product === undefined ? [] : [product];
      }) ?? [];
  const firstAvailableProductId = products.find((product) => product.available)?.id ?? "";
  const receiptProductMissing =
    receiptProductId.length > 0 &&
    products.every((product) => product.id !== receiptProductId || !product.available);
  const cartCount = cart.reduce((total, item) => total + item.quantity, 0);
  const cartProducts = cart
    .map((item) => {
      const product = products.find((candidate) => candidate.id === item.productId);
      return product === undefined ? null : { ...product, quantity: item.quantity };
    })
    .filter((item): item is PublicStorefrontProductSummary & { quantity: number } => item !== null);
  const orderTotal = cartProducts.reduce(
    (total, product) => total + (product.sellingPrice ?? 0) * product.quantity,
    0
  );
  const storefrontCardOpen =
    receiptOpen || cartProducts.length > 0 || checkoutOpen || careRequestType !== null;

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const messageList = messageListRef.current;

      if (messageList === null) {
        return;
      }

      messageList.scrollTo({
        top: messageList.scrollHeight,
        behavior: "smooth"
      });
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [
    messages.length,
    cartProducts.length,
    checkoutOpen,
    receiptOpen,
    crmNotes.length,
    catalogueOpen,
    careNotesOpen
  ]);

  useEffect(() => {
    if (receiptProductId.length === 0 || receiptProductMissing) {
      setReceiptProductId(firstAvailableProductId);
    }
  }, [firstAvailableProductId, receiptProductId, receiptProductMissing]);

  useEffect(() => {
    if (props.productId !== null && props.productId !== undefined) {
      setCatalogueOpen(true);
    }
  }, [props.productId]);

  function openStorefrontProduct(product: PublicStorefrontProductSummary) {
    openedProductInAppRef.current = true;
    setCatalogueOpen(true);
    navigateToBrowserUrl(routes.storefrontProduct(props.agentId, product.id));
  }

  function closeStorefrontProduct() {
    if (openedProductInAppRef.current) {
      openedProductInAppRef.current = false;
      window.history.back();
      return;
    }
    navigateToBrowserUrl(routes.publicAgent(props.agentId), { replace: true });
  }

  function appendMessage(
    author: StorefrontChatMessage["author"],
    body: string,
    id?: string,
    productId?: string
  ) {
    setMessages((currentMessages) => [
      ...currentMessages,
      {
        id: id ?? `${author}-${Date.now()}-${currentMessages.length}`,
        author,
        body,
        ...(productId === undefined ? {} : { productId })
      }
    ]);
  }

  function addCrmNote(label: string, body: string) {
    setCareNotesOpen(true);
    setCrmNotes((notes) => [
      ...notes,
      {
        id: `crm-${Date.now()}-${notes.length}`,
        label,
        body
      }
    ]);
  }

  function requestCallback() {
    appendMessage("customer", "I would like a callback.");
    setCareRequestType("callback");
    appendMessage("agent", "Add your name and phone number so I can send the callback request.");
  }

  function handleStorefrontAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";

    if (files.length === 0) {
      return;
    }

    const attachmentNames = files.slice(0, 10).map((file) => file.name);
    const names = attachmentNames.join(", ");
    void runAction("storefront-attachment", async () => {
      try {
        await postJson<PublicStorefrontMessageResponse>(
          `/public/storefronts/${encodeURIComponent(props.agentId)}/messages`,
          { capabilityToken, body: `Attachment references: ${names}`, attachmentNames }
        );
        appendMessage("customer", `Shared ${names}`);
        appendMessage(
          "agent",
          "The store received the attachment names with your message. File contents are not uploaded in this version."
        );
      } catch (caught) {
        appendMessage("agent", getErrorMessage(caught));
      }
    });
  }

  function requestQuote() {
    if (cartCount === 0) {
      appendMessage(
        "agent",
        "Add the products you are interested in first, then I can prepare a quote request."
      );
      return;
    }

    appendMessage("customer", "Please prepare a quote.");
    setCareRequestType("quote");
    appendMessage("agent", "Add your contact details and I will send the quote request.");
  }

  function requestSupport() {
    appendMessage("customer", "I need customer support.");
    setCareRequestType("support");
    appendMessage("agent", "Describe what you need and I will send it to customer care.");
  }

  function registerNewCustomerByAgent() {
    if (storefront === null) {
      return;
    }

    appendMessage("customer", "Help me register someone new.");
    setCareRequestType("registration");
    appendMessage(
      "agent",
      `Add their contact details or share ${storefront.commerceAddress} with them.`
    );
  }

  function addProductToCart(product: PublicStorefrontProductSummary) {
    setCart((currentCart) => {
      const existing = currentCart.find((item) => item.productId === product.id);

      if (existing === undefined) {
        return [...currentCart, { productId: product.id, quantity: 1 }];
      }

      return currentCart.map((item) =>
        item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item
      );
    });
    appendMessage("customer", `Add ${product.name} to my order.`);
    appendMessage("agent", `${product.name} is in your order. Tap Checkout when you're ready.`);
  }

  function addReceiptProduct() {
    const product = availableProducts.find((item) => item.id === receiptProductId);

    if (product === undefined) {
      return;
    }

    addProductToCart(product);
    setReceiptOpen(true);
  }

  function updateCartQuantity(productId: string, quantity: number) {
    setCart((currentCart) =>
      quantity <= 0
        ? currentCart.filter((item) => item.productId !== productId)
        : currentCart.map((item) => (item.productId === productId ? { ...item, quantity } : item))
    );
  }

  function removeCartItem(productId: string) {
    setCart((currentCart) => currentCart.filter((item) => item.productId !== productId));
  }

  async function handleDraftSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (storefrontCardOpen) return;
    await sendMessage(draft.trim());
  }

  async function sendMessage(message: string) {
    if (message.length === 0) return;

    const persisted = await runAction("storefront-message", async () => {
      try {
        return await postJson<PublicStorefrontMessageResponse>(
          `/public/storefronts/${encodeURIComponent(props.agentId)}/messages`,
          { capabilityToken, body: message, attachmentNames: [] }
        );
      } catch (caught) {
        appendMessage("agent", getErrorMessage(caught));
        return null;
      }
    });
    if (persisted == null) return;
    setDraft("");
    // The stored id, so the conversation check never shows this message twice.
    appendMessage("customer", message, persisted.id);

    const lowerMessage = message.toLowerCase();
    const matchedProduct = findBestPublicProduct(message, availableProducts);

    if (matchedProduct !== null && hasUseVerb(message)) {
      setCart((currentCart) => {
        const existing = currentCart.find((item) => item.productId === matchedProduct.id);

        if (existing === undefined) {
          return [...currentCart, { productId: matchedProduct.id, quantity: 1 }];
        }

        return currentCart.map((item) =>
          item.productId === matchedProduct.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      });
      appendMessage(
        "agent",
        `${matchedProduct.name} is in your order. Tap Checkout when you're ready.`
      );
      addCrmNote("Product interest", `Customer added ${matchedProduct.name} from chat.`);
      return;
    }

    if (matchedProduct !== null) {
      // "Do you have rice?" is answered with the price and an Add button, not a command to retype.
      appendMessage(
        "agent",
        matchedProduct.sellingPrice === null
          ? `Yes, we have ${matchedProduct.name}. ${storefront?.businessName ?? "The shop"} will tell you today's price.`
          : `Yes, we have ${matchedProduct.name}: ${formatMoney(matchedProduct.sellingPrice)} ${["unit", "piece"].includes(matchedProduct.unit) ? "each" : `per ${matchedProduct.unit}`}.`,
        undefined,
        matchedProduct.sellingPrice === null ? undefined : matchedProduct.id
      );
      return;
    }

    if (lowerMessage.includes("checkout") || lowerMessage.includes("order")) {
      if (cartCount === 0) {
        appendMessage("agent", "Choose at least one product first, then I can help you check out.");
        return;
      }

      setCheckoutOpen(true);
      appendMessage("agent", "I can prepare checkout now. Please add your details below.");
      return;
    }

    if (lowerMessage.includes("quote") || lowerMessage.includes("estimate")) {
      requestQuote();
      return;
    }

    if (
      lowerMessage.includes("support") ||
      lowerMessage.includes("complaint") ||
      lowerMessage.includes("return") ||
      lowerMessage.includes("refund")
    ) {
      requestSupport();
      return;
    }

    if (
      lowerMessage.includes("call") ||
      lowerMessage.includes("contact me") ||
      lowerMessage.includes("follow up")
    ) {
      requestCallback();
      return;
    }

    if (
      lowerMessage.includes("product") ||
      lowerMessage.includes("list") ||
      lowerMessage.includes("browse") ||
      lowerMessage.includes("stock") ||
      lowerMessage.includes("price") ||
      lowerMessage.includes("how much")
    ) {
      setCatalogueOpen(true);
      appendMessage(
        "agent",
        products.length === 0
          ? "There are no products listed right now."
          : "Here is what we have, with today's prices. Tap Add on anything you want."
      );
      return;
    }

    // The message is stored in the shop's inbox, and their reply shows up on this page.
    appendMessage(
      "agent",
      `${storefront?.businessName ?? "The shop"} will see your message and reply here.`
    );
  }

  async function handleCheckoutSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      cartCount === 0 ||
      checkoutDetails.name.trim() === "" ||
      checkoutDetails.phone.trim() === ""
    ) {
      appendMessage(
        "agent",
        "I need your name, phone number, and at least one product to prepare checkout."
      );
      return;
    }

    await runAction("storefront-order", async () => {
      try {
        await postJson<PublicOrderResponse>(
          `/public/storefronts/${encodeURIComponent(props.agentId)}/orders`,
          {
            capabilityToken,
            customerName: checkoutDetails.name.trim(),
            phone: checkoutDetails.phone.trim(),
            note: checkoutDetails.note.trim() || null,
            items: cartProducts.map((product) => ({
              productId: product.id,
              quantity: product.quantity
            }))
          }
        );
        setCheckoutOpen(false);
        setCart([]);
        appendMessage(
          "agent",
          `Your order for ${formatMoney(orderTotal)} is with ${storefront?.businessName ?? "the shop"}. They will confirm it and reply here.`
        );
      } catch (caught) {
        appendMessage("agent", getErrorMessage(caught));
      }
    });
  }

  async function handleCareRequestSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (careRequestType === null) return;
    const phone = checkoutDetails.phone.trim();
    if (careRequestType === "callback" && phone === "") {
      appendMessage("agent", "A phone number is required for a callback.");
      return;
    }
    await runAction("storefront-care", async () => {
      try {
        const itemSummary = cartProducts
          .map((product) => `${product.quantity} × ${product.name}`)
          .join(", ");
        const request = await postJson<PublicCustomerCareRequestResponse>(
          `/public/storefronts/${encodeURIComponent(props.agentId)}/customer-care`,
          {
            type: careRequestType,
            customerName: checkoutDetails.name.trim() || null,
            phone: phone || null,
            message: [checkoutDetails.note.trim(), itemSummary].filter(Boolean).join(" · ") || null
          }
        );
        appendMessage(
          "agent",
          `${formatCareRequestType(request.type)} request ${request.id.slice(0, 8)} was sent to the store.`
        );
        addCrmNote("Customer care", `${formatCareRequestType(request.type)} request sent.`);
        setCareRequestType(null);
      } catch (caught) {
        appendMessage("agent", getErrorMessage(caught));
      }
    });
  }

  if (status === "loading") {
    return (
      <Surface title="Grogoni">
        <main className="public-storefront-shell">
          <section className="public-chat-panel">
            <div className="message grogoniclaw">
              <span>Agent</span>
              <p>Loading storefront...</p>
            </div>
          </section>
        </main>
      </Surface>
    );
  }

  if (status === "error" || storefront === null) {
    return (
      <Surface title="Grogoni">
        <main className="public-storefront-shell">
          <section className="public-chat-panel">
            <div className="message grogoniclaw">
              <span>Agent</span>
              <p>
                <AuthenticationActionMessage message={error || "Storefront was not found."} />
              </p>
            </div>
          </section>
        </main>
      </Surface>
    );
  }

  const storefrontUrl = createStorefrontUrl(storefront.grogoniId);

  return (
    <Surface title={`${storefront.businessName} storefront`}>
      {liveOpen && storefront.liveHost ? (
        <Suspense fallback={null}>
          <LiveHostFeed
            agentId={props.agentId}
            capabilityToken={capabilityToken}
            hostName={storefront.liveHost.hostName}
            onAddToCart={(productId) => {
              const product = availableProducts.find((candidate) => candidate.id === productId);
              if (product) addProductToCart(product);
            }}
            onClose={() => setLiveOpen(false)}
          />
        </Suspense>
      ) : null}
      <main className="public-storefront-shell">
        <section className="public-chat-panel" aria-label="Storefront chat">
          <div className="public-chat-header">
            <span className="agent-avatar" aria-hidden="true">
              {Array.from(storefront.businessName.trim())[0]?.toUpperCase() ?? "S"}
            </span>
            <div>
              <strong>{storefront.businessName}</strong>
              <span>
                {storefront.commerceAddress} · {storefront.presence.status}
              </span>
              <ShopSign status={storefront.presence.status} compact />
            </div>
            <div className="public-chat-actions">
              {installPrompt.canInstall ? (
                <button
                  className="header-action-button workspace"
                  type="button"
                  onClick={() => void installPrompt.installApp()}
                >
                  Install
                </button>
              ) : null}
              {storefront.liveHost && capabilityToken ? (
                <button
                  className="header-action-button workspace"
                  type="button"
                  onClick={() => setLiveOpen(true)}
                  aria-label={ownerLiveHostCopy(liveHostLanguage()).watchLabel(
                    storefront.liveHost.hostName
                  )}
                >
                  {ownerLiveHostCopy(liveHostLanguage()).watch}
                </button>
              ) : null}
              <button
                className="header-action-button"
                type="button"
                onClick={() => setCatalogueOpen((current) => !current)}
              >
                Catalogue
              </button>
              <button
                className="header-action-button"
                type="button"
                onClick={() => setReceiptOpen((current) => !current)}
              >
                Receipt {cartCount > 0 ? cartCount : ""}
              </button>
              <details className="customer-care-menu">
                <summary className="header-signout-button">Customer care</summary>
                <div className="customer-care-dropdown">
                  <button type="button" onClick={requestCallback}>
                    Request callback
                  </button>
                  <button type="button" onClick={requestQuote}>
                    Request quote
                  </button>
                  <button type="button" onClick={requestSupport}>
                    Support
                  </button>
                  <button type="button" onClick={registerNewCustomerByAgent}>
                    Register customer
                  </button>
                </div>
              </details>
            </div>
          </div>

          <div className="public-message-list" ref={messageListRef}>
            <div className="message grogoniclaw">
              <span>{storefront.businessName}</span>
              <p>Karibu! Ask about stock, prices or delivery.</p>
            </div>
            {messages.length === 0 ? (
              <div className="storefront-quick-questions" aria-label="Quick questions">
                {storefrontQuickAsks.map((ask) => (
                  <button
                    key={ask.label}
                    type="button"
                    className="secondary"
                    disabled={isPending("storefront-message")}
                    onClick={() => void sendMessage(ask.message)}
                  >
                    {ask.label}
                  </button>
                ))}
              </div>
            ) : null}
            {storefront.agentMandate && storefrontMandateHasDetail(storefront.agentMandate) ? (
              <StorefrontAgentMandate
                businessName={storefront.businessName}
                mandate={storefront.agentMandate}
              />
            ) : null}

            {usualProducts.length > 0 ? (
              <section className="storefront-usual" aria-label={usualCopy.title}>
                <strong>{usualCopy.title}</strong>
                <div>
                  {usualProducts.map((product) => (
                    <button
                      type="button"
                      key={product.id}
                      aria-label={usualCopy.add(product.name)}
                      onClick={() => addProductToCart(product)}
                    >
                      + {product.name}
                      {product.sellingPrice === null
                        ? ""
                        : ` · ${formatMoney(product.sellingPrice)}`}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {activeProduct !== null ? (
              <section className="storefront-product-card" aria-label="Product details">
                {activeProduct.image === null ? null : (
                  <img src={activeProduct.image} alt={activeProduct.name} loading="lazy" />
                )}
                <div className="storefront-card-header">
                  <div>
                    <span>Product</span>
                    <strong>{activeProduct.name}</strong>
                  </div>
                  <button className="secondary" type="button" onClick={closeStorefrontProduct}>
                    Back
                  </button>
                </div>
                <p>
                  Sold by {storefront.businessName} · {activeProduct.unit} ·{" "}
                  {activeProduct.sellingPrice === null
                    ? "Ask for price"
                    : formatMoney(activeProduct.sellingPrice)}
                </p>
                <button type="button" onClick={() => addProductToCart(activeProduct)}>
                  Add to receipt
                </button>
              </section>
            ) : props.productId !== null && props.productId !== undefined ? (
              <section className="storefront-product-card" aria-label="Product unavailable">
                <div className="storefront-card-header">
                  <strong>Product unavailable</strong>
                  <button className="secondary" type="button" onClick={closeStorefrontProduct}>
                    Back to catalogue
                  </button>
                </div>
              </section>
            ) : null}

            {catalogueOpen ? (
              <section className="storefront-product-card" aria-label="Product list">
                <div className="storefront-card-header">
                  <div>
                    <span>Catalogue</span>
                    <strong>
                      {products.length === 0 ? "No products listed" : "Swipe products"}
                    </strong>
                  </div>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setCatalogueOpen(false)}
                  >
                    Close
                  </button>
                </div>
                <div className="storefront-product-grid">
                  {products.length === 0 ? (
                    <p>No products are available right now.</p>
                  ) : (
                    products.map((product) => (
                      <article key={product.id} className="storefront-product-tile">
                        {product.image === null ? null : (
                          <img src={product.image} alt={product.name} loading="lazy" />
                        )}
                        <div>
                          <strong>{product.name}</strong>
                          <span>
                            {product.unit} ·{" "}
                            {product.sellingPrice === null
                              ? "Ask for price"
                              : formatMoney(product.sellingPrice)}
                          </span>
                        </div>
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => openStorefrontProduct(product)}
                        >
                          View
                        </button>
                        <button type="button" onClick={() => addProductToCart(product)}>
                          Add
                        </button>
                      </article>
                    ))
                  )}
                </div>
              </section>
            ) : null}

            {receiptOpen ? (
              <section className="storefront-receipt" aria-label="Receipt">
                <div className="storefront-card-header">
                  <div>
                    <span>Receipt</span>
                    <strong>
                      {cartCount} item{cartCount === 1 ? "" : "s"}
                    </strong>
                  </div>
                  <button className="secondary" type="button" onClick={() => setReceiptOpen(false)}>
                    Close
                  </button>
                </div>
                {cartProducts.length === 0 ? (
                  <p>No purchases selected yet. Add products to build a receipt.</p>
                ) : (
                  <div className="storefront-receipt-lines">
                    {cartProducts.map((product) => (
                      <div key={product.id}>
                        <span>{product.name}</span>
                        <input
                          aria-label={`${product.name} receipt quantity`}
                          min="0"
                          inputMode="numeric"
                          type="number"
                          value={product.quantity}
                          onChange={(event) =>
                            updateCartQuantity(
                              product.id,
                              Number.parseInt(event.target.value, 10) || 0
                            )
                          }
                        />
                        <button type="button" onClick={() => removeCartItem(product.id)}>
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="storefront-receipt-add">
                  <select
                    aria-label="Add receipt item"
                    value={receiptProductId}
                    onChange={(event) => setReceiptProductId(event.target.value)}
                  >
                    {availableProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addReceiptProduct}
                    disabled={receiptProductId === ""}
                  >
                    Add item
                  </button>
                </div>
                <p>Storefront: {storefrontUrl}</p>
              </section>
            ) : null}

            {cartProducts.length > 0 ? (
              <section className="storefront-cart-summary" aria-label="Cart">
                <div className="storefront-card-header">
                  <div>
                    <span>Order</span>
                    <strong>
                      {cartCount} item{cartCount === 1 ? "" : "s"}
                    </strong>
                  </div>
                  <button className="secondary" type="button" onClick={() => setCart([])}>
                    Close
                  </button>
                </div>
                <div className="storefront-cart-lines">
                  {cartProducts.map((product) => (
                    <div key={product.id}>
                      <span>{product.name}</span>
                      <input
                        aria-label={`${product.name} quantity`}
                        min="0"
                        inputMode="numeric"
                        type="number"
                        value={product.quantity}
                        onChange={(event) =>
                          updateCartQuantity(
                            product.id,
                            Number.parseInt(event.target.value, 10) || 0
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
                <p className="storefront-order-total">
                  <span>Total</span>
                  <strong>{formatMoney(orderTotal)}</strong>
                </p>
                <button type="button" onClick={() => setCheckoutOpen(true)}>
                  Checkout
                </button>
              </section>
            ) : null}

            {crmNotes.length > 0 && careNotesOpen ? (
              <section className="storefront-crm-card" aria-label="Customer care notes">
                <div className="storefront-card-header">
                  <div>
                    <span>Customer care</span>
                    <strong>Conversation and follow-up</strong>
                  </div>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setCareNotesOpen(false)}
                  >
                    Close
                  </button>
                </div>
                <div className="storefront-crm-notes" aria-label="Conversation notes">
                  {crmNotes.slice(-3).map((note) => (
                    <p key={note.id}>
                      <strong>{note.label}</strong>
                      <span>{note.body}</span>
                    </p>
                  ))}
                </div>
              </section>
            ) : null}

            {messages.map((message) => (
              <div
                key={message.id}
                className={`message ${
                  message.author === "customer"
                    ? "merchant"
                    : message.author === "shop"
                      ? "grogoniclaw storefront-shop-reply"
                      : "grogoniclaw"
                }`}
              >
                <span>
                  {message.author === "customer"
                    ? "You"
                    : message.author === "shop"
                      ? (storefront?.businessName ?? "The shop")
                      : storefront.businessName}
                </span>
                <p>
                  {message.author === "agent" ? (
                    <AuthenticationActionMessage message={message.body} />
                  ) : (
                    message.body
                  )}
                </p>
                {message.productId === undefined
                  ? null
                  : (() => {
                      const product = availableProducts.find(
                        (item) => item.id === message.productId
                      );
                      return product === undefined ? null : (
                        <button
                          type="button"
                          className="storefront-answer-add"
                          onClick={() => addProductToCart(product)}
                        >
                          Add {product.name}
                        </button>
                      );
                    })()}
                {message.author !== "customer" ? (
                  <ReadAloudButton
                    readAloud={readAloud}
                    messageId={message.id}
                    text={message.body}
                  />
                ) : null}
              </div>
            ))}

            {careRequestType !== null ? (
              <form className="storefront-checkout" onSubmit={handleCareRequestSubmit}>
                <div className="storefront-card-header">
                  <div className="section-heading">
                    <p className="eyebrow">Customer care</p>
                    <h3>{formatCareRequestType(careRequestType)} request</h3>
                  </div>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setCareRequestType(null)}
                    disabled={isPending("storefront-care")}
                  >
                    Close
                  </button>
                </div>
                <label>
                  Name
                  <input
                    value={checkoutDetails.name}
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, name: event.target.value })
                    }
                  />
                </label>
                <label>
                  Phone {careRequestType === "callback" ? "(required)" : "(optional)"}
                  <input
                    value={checkoutDetails.phone}
                    inputMode="tel"
                    required={careRequestType === "callback"}
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, phone: event.target.value })
                    }
                  />
                </label>
                <label>
                  Details
                  <textarea
                    value={checkoutDetails.note}
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, note: event.target.value })
                    }
                    rows={3}
                  />
                </label>
                <button type="submit" disabled={isPending("storefront-care")}>
                  {isPending("storefront-care") ? "Sending…" : "Send request"}
                </button>
              </form>
            ) : null}

            {checkoutOpen ? (
              <form className="storefront-checkout" onSubmit={handleCheckoutSubmit}>
                <div className="storefront-card-header">
                  <div className="section-heading">
                    <p className="eyebrow">Checkout</p>
                    <h3>Your order</h3>
                  </div>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setCheckoutOpen(false)}
                  >
                    Close
                  </button>
                </div>
                <ul className="storefront-checkout-lines" aria-label="Order summary">
                  {cartProducts.map((product) => (
                    <li key={product.id}>
                      <span>
                        {product.quantity} × {product.name}
                      </span>
                      <span>{formatMoney((product.sellingPrice ?? 0) * product.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <p className="storefront-order-total">
                  <span>Total</span>
                  <strong>{formatMoney(orderTotal)}</strong>
                </p>
                <label>
                  Name
                  <input
                    value={checkoutDetails.name}
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, name: event.target.value })
                    }
                    required
                  />
                </label>
                <label>
                  Phone
                  <input
                    value={checkoutDetails.phone}
                    inputMode="tel"
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, phone: event.target.value })
                    }
                    required
                  />
                </label>
                <label>
                  Note
                  <textarea
                    value={checkoutDetails.note}
                    onChange={(event) =>
                      setCheckoutDetails({ ...checkoutDetails, note: event.target.value })
                    }
                    rows={3}
                  />
                </label>
                <button type="submit" disabled={isPending("storefront-order")}>
                  {isPending("storefront-order") ? "Sending order…" : "Send order"}
                </button>
              </form>
            ) : null}
          </div>

          <StorefrontCallBar call={call} shopName={storefront.businessName} />
          <form className="storefront-composer" onSubmit={handleDraftSubmit}>
            <button
              className="icon-button composer-icon-button"
              type="button"
              aria-label={voiceInput.listening ? "Stop voice input" : "Voice input"}
              aria-pressed={voiceInput.listening}
              onClick={voiceInput.toggle}
              disabled={storefrontCardOpen}
            >
              <span className="mic-icon" aria-hidden="true" />
            </button>
            <button
              className="icon-button composer-icon-button"
              type="button"
              aria-label="Attach file"
              onClick={() => storefrontFileInputRef.current?.click()}
              disabled={storefrontCardOpen}
            >
              <span className="attach-icon" aria-hidden="true" />
            </button>
            <input
              ref={storefrontFileInputRef}
              className="chat-file-input"
              type="file"
              multiple
              accept={chatAttachmentAccept}
              onChange={handleStorefrontAttachmentChange}
            />
            <input
              aria-label="Message the storefront agent"
              disabled={storefrontCardOpen}
              placeholder={
                storefrontCardOpen
                  ? "Close the open card to resume chat"
                  : `Message ${storefront.businessName}…`
              }
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" disabled={storefrontCardOpen || isPending("storefront-message")}>
              <span className="send-icon" aria-hidden="true" />
              <span className="visually-hidden">Send</span>
            </button>
          </form>
          {voiceInput.listening || voiceInput.error ? (
            <small role="status">{voiceInput.error ?? "Listening… Speak your message."}</small>
          ) : null}
          <footer className="app-credits">
            <span>Karibu Grogoni</span>
          </footer>
        </section>
      </main>
    </Surface>
  );
}

/** The welcome's one-tap questions (design-reference/grogoni-home-mockup.html, shop link). */
const storefrontQuickAsks = [
  { label: "What's in stock?", message: "What do you have in stock?" },
  { label: "Prices", message: "What are your prices?" },
  { label: "Delivery", message: "Do you deliver today?" }
] as const;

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

// Words in a product name that say nothing about which product it is.
const productNameFiller = new Set(["kg", "bag", "bags", "unit", "piece", "pack", "litre", "box"]);

/**
 * The product a customer's message names. A customer says "rice", not "Pishori rice 2kg", so a
 * product matches when the message has any of its distinctive name words; the one with the most
 * such words wins. Falls back to the stricter whole-name match.
 */
export function findBestPublicProduct(
  message: string,
  products: PublicStorefrontProductSummary[]
): PublicStorefrontProductSummary | null {
  const words = new Set(tokenizeSearchText(message));
  let best: { product: PublicStorefrontProductSummary; hits: number } | null = null;
  for (const product of products) {
    const hits = tokenizeSearchText(product.name).filter(
      (token) =>
        token.length > 2 && !/\d/.test(token) && !productNameFiller.has(token) && words.has(token)
    ).length;
    if (hits > 0 && (best === null || hits > best.hits)) best = { product, hits };
  }
  return (
    best?.product ??
    findBestByName(message, products, (product) => [product.name, product.unit].join(" "))
  );
}
