// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Following an order, and a pay link's page (docs/commerce/order-tracking.md, pay-links.md).

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
vi.mock("../apps/web/src/shop-hub-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  shopHubLanguage: () => "sw"
}));

const { BuyerOrderPanel } = await import("../apps/web/src/BuyerOrderPanel");
const { PublicPayPage } = await import("../apps/web/src/PublicPayPage");

const detail = (overrides: object = {}) => ({
  buyOrderId: "o1",
  businessId: "b1",
  agentId: "mama",
  businessName: "Duka la Mama",
  status: "accepted",
  invoiceNumber: "INV-3",
  createdAt: "2026-12-06T07:00:00Z",
  items: [
    { productId: "maziwa", title: "Maziwa 500ml", quantity: 3, unitPrice: 60, lineTotal: 180 }
  ],
  total: 180,
  balance: 0,
  paymentChoice: "mpesa",
  payments: [
    { method: "mpesa", amount: 180, reference: "TLK1X2Y3Z4", createdAt: "2026-12-06T08:00:00Z" }
  ],
  steps: [
    { key: "placed", at: "2026-12-06T07:00:00Z" },
    { key: "accepted", at: "2026-12-06T07:30:00Z" },
    { key: "paid", at: "2026-12-06T08:00:00Z" },
    { key: "delivered", at: null }
  ],
  ended: null,
  reorder: [
    {
      agentId: "mama",
      businessId: "b1",
      sourceLabel: "Duka la Mama",
      productId: "maziwa",
      title: "Maziwa 500ml",
      quantity: 3,
      price: 65,
      available: true
    }
  ],
  ...overrides
});

describe("following an order", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    postJson.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;

  it("shows the steps, the receipt with the M-Pesa code, and orders the same again", async () => {
    fetchFreshJson.mockResolvedValue(detail());
    const onAddToCart = vi.fn();
    act(() => root.render(<BuyerOrderPanel buyOrderId="o1" onAddToCart={onAddToCart} />));
    await flush();
    expect(fetchFreshJson).toHaveBeenCalledWith("/buy/orders/o1");
    const steps = [...host.querySelectorAll(".buyer-order-steps li")];
    expect(steps.map((step) => step.getAttribute("data-done"))).toEqual([
      "true",
      "true",
      "true",
      "false"
    ]);
    expect(steps[1]!.textContent).toContain("Duka limekubali");
    expect(host.textContent).toContain("M-Pesa · TLK1X2Y3Z4");
    expect(host.querySelector(".buyer-pay")).toBeNull();
    act(() => button("Agiza hizi tena").click());
    expect(onAddToCart).toHaveBeenCalledWith(
      expect.objectContaining({ productId: "maziwa", price: 65, agentId: "mama" }),
      3
    );
    expect(button("Zimewekwa kikapuni.").disabled).toBe(true);
  });

  it("says when the shop declined", async () => {
    fetchFreshJson.mockResolvedValue(
      detail({ status: "rejected", ended: "rejected", payments: [], balance: 180 })
    );
    act(() => root.render(<BuyerOrderPanel buyOrderId="o1" onAddToCart={vi.fn()} />));
    await flush();
    expect(host.textContent).toContain("Duka limekataa oda hii.");
    expect(host.querySelector(".buyer-order-steps")).toBeNull();
    expect(host.querySelector(".buyer-pay")).toBeNull();
  });
});

describe("a pay link's page", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    postJson.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
  const page = (overrides: object = {}) => ({
    businessName: "Fuata Shop",
    invoiceNumber: "INV-9",
    items: [{ title: "Maziwa 500ml", quantity: 2, lineTotal: 120 }],
    total: 120,
    balance: 120,
    mpesa: {
      kind: "paybill",
      number: "600100",
      accountReference: "FUATA",
      stkEnabled: true,
      environment: "production"
    },
    latestMpesa: null,
    expiresAt: "2027-01-05T00:00:00Z",
    ...overrides
  });

  it("sends the M-Pesa prompt to the number typed, then waits", async () => {
    fetchFreshJson
      .mockResolvedValueOnce(page())
      .mockResolvedValue(
        page({ latestMpesa: { id: "p1", status: "pending", receipt: null, message: null } })
      );
    postJson.mockResolvedValue({ id: "p1", status: "pending" });
    act(() => root.render(<PublicPayPage token="tok_abcdefghijklmnopqrstuvwxyz" />));
    await flush();
    expect(fetchFreshJson).toHaveBeenCalledWith("/public/pay/tok_abcdefghijklmnopqrstuvwxyz");
    expect(host.querySelector("h1")?.textContent).toBe("Lipa Fuata Shop");
    const input = host.querySelector<HTMLInputElement>('input[type="tel"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "0722000111"
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => [...host.querySelectorAll("button")][0]!.click());
    await flush();
    expect(postJson).toHaveBeenCalledWith("/public/pay/tok_abcdefghijklmnopqrstuvwxyz/mpesa", {
      phone: "0722000111"
    });
    expect(host.textContent).toContain("Angalia simu yako");
  });

  it("shows the paybill without keys, the receipt once paid, and an expired link", async () => {
    fetchFreshJson.mockResolvedValue(
      page({
        mpesa: { kind: "paybill", number: "600100", accountReference: "FUATA", stkEnabled: false }
      })
    );
    act(() => root.render(<PublicPayPage token="tok_abcdefghijklmnopqrstuvwxyz" />));
    await flush();
    expect(host.textContent).toContain("Paybill 600100, akaunti FUATA");
    act(() => root.unmount());

    root = createRoot(host);
    fetchFreshJson.mockResolvedValue(
      page({
        balance: 0,
        latestMpesa: { id: "p1", status: "paid", receipt: "TLP9Q8R7S6", message: null }
      })
    );
    act(() => root.render(<PublicPayPage token="tok_abcdefghijklmnopqrstuvwxyz" />));
    await flush();
    expect(host.textContent).toContain("Imelipwa. M-Pesa TLP9Q8R7S6.");
    act(() => root.unmount());

    root = createRoot(host);
    fetchFreshJson.mockRejectedValue(new Error("404"));
    act(() => root.render(<PublicPayPage token="tok_abcdefghijklmnopqrstuvwxyz" />));
    await flush();
    expect(host.textContent).toContain("hakifanyi kazi tena");
  });
});
