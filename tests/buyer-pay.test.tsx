// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Paying an order, and how a shop takes money (docs/commerce/payments.md).

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
const putJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  putJson: (...args: unknown[]) => putJson(...args)
}));
vi.mock("../apps/web/src/shop-hub-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  shopHubLanguage: () => "sw"
}));

const { BuyerPayPanel } = await import("../apps/web/src/BuyerPayPanel");
const { PaymentSettingsCard } = await import("../apps/web/src/PaymentSettingsCard");

// Made-up Daraja keys, built at runtime so no key-like literal sits in the repository.
const fakeDaraja = {
  consumerKey: ["test", "consumer", "key"].join("-"),
  consumerSecret: ["test", "consumer", "secret"].join("-"),
  passkey: ["test", "pass", "key"].join("-")
};

const options = (overrides: object = {}) => ({
  buyOrderId: "o1",
  businessId: "b1",
  businessName: "Duka la Mama",
  invoiceNumber: "INV-1",
  total: 300,
  balance: 300,
  confirmed: true,
  choice: null,
  mpesa: {
    kind: "till",
    number: "5551234",
    accountReference: null,
    stkEnabled: true,
    environment: "production"
  },
  payOnDelivery: true,
  payLater: true,
  payLaterMaxDays: 7,
  latestMpesa: null,
  creditRequest: null,
  ...overrides
});

describe("buyer pay panel", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    postJson.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });
  const flush = () => act(async () => await vi.advanceTimersByTimeAsync(0));
  const button = (start: string) =>
    [...host.querySelectorAll("button")].find((item) => item.textContent?.startsWith(start))!;
  const type = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  it("prompts the phone, waits for M-Pesa, and shows the receipt", async () => {
    const paid = { id: "p1", status: "paid", receipt: "TLK1X2Y3Z4", message: null };
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.startsWith("/buy/payments/")
        ? paid
        : options(fetchFreshJson.mock.calls.length > 2 ? { balance: 0 } : {})
    );
    postJson.mockResolvedValue({ id: "p1", status: "pending", receipt: null, message: null });
    const onChanged = vi.fn();
    act(() => root.render(<BuyerPayPanel buyOrderId="o1" onChanged={onChanged} />));
    await flush();
    expect(host.textContent).toContain("Lipa Duka la Mama");
    const pay = button("Lipa");
    expect(pay.disabled).toBe(true);
    act(() => type(host.querySelector('input[type="tel"]')!, "0712345678"));
    await act(async () => button("Lipa").click());
    expect(postJson).toHaveBeenCalledWith("/buy/orders/o1/pay/mpesa", { phone: "0712345678" });
    expect(host.textContent).toContain("Angalia simu yako");
    await act(async () => await vi.advanceTimersByTimeAsync(3100));
    await flush();
    expect(fetchFreshJson).toHaveBeenCalledWith("/buy/payments/mpesa/p1");
    expect(host.textContent).toContain("Imelipwa. M-Pesa TLK1X2Y3Z4.");
    expect(onChanged).toHaveBeenCalled();
  });

  it("waits for the shop to accept, shows a till to pay by hand, and takes the other choices", async () => {
    fetchFreshJson.mockResolvedValue(options({ confirmed: false }));
    act(() => root.render(<BuyerPayPanel buyOrderId="o1" />));
    await flush();
    expect(host.textContent).toContain("Duka bado halijakubali oda");
    act(() => root.unmount());
    root = createRoot(host);

    fetchFreshJson.mockResolvedValue(
      options({
        mpesa: { kind: "till", number: "5551234", accountReference: null, stkEnabled: false }
      })
    );
    postJson.mockImplementation(async (path: string) =>
      path.endsWith("/on-delivery")
        ? options({ choice: "on_delivery" })
        : options({
            choice: "later",
            creditRequest: { id: "c1", status: "pending", dueAt: "2026-12-10T15:00:00Z" }
          })
    );
    act(() => root.render(<BuyerPayPanel buyOrderId="o1" />));
    await flush();
    expect(host.textContent).toContain("Buy Goods, till 5551234");
    await act(async () => button("Nitalipa nikipokea").click());
    expect(host.textContent).toContain("Utalipa oda ikifika.");
    act(() => type(host.querySelector('input[type="date"]')!, "2026-12-10"));
    await act(async () => button("Omba kulipa baadaye").click());
    expect(postJson).toHaveBeenLastCalledWith("/buy/orders/o1/pay/later", {
      dueAt: "2026-12-10T15:00:00.000Z"
    });
    expect(host.textContent).toContain("Inasubiri duka");
  });
});

describe("payment settings card", () => {
  it("saves the till and keys without ever showing the keys again", async () => {
    vi.useRealTimers();
    const host = document.createElement("div");
    const root = createRoot(host);
    fetchFreshJson.mockReset();
    putJson.mockReset();
    fetchFreshJson.mockResolvedValue({
      businessId: "b1",
      mpesa: null,
      payOnDelivery: true,
      payLater: false,
      payLaterMaxDays: 14,
      updatedAt: null
    });
    putJson.mockImplementation(async (_path: string, body: Record<string, unknown>) => ({
      businessId: "b1",
      mpesa: {
        kind: "till",
        number: "5551234",
        accountReference: null,
        stkEnabled: true,
        environment: "production"
      },
      payOnDelivery: true,
      payLater: body.payLater,
      payLaterMaxDays: 14,
      updatedAt: "2026-12-06T08:00:00Z"
    }));
    act(() => root.render(<PaymentSettingsCard businessId="b1" language="sw" />));
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
    const select = host.querySelector("select")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
        select,
        "till"
      );
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const inputs = [...host.querySelectorAll("input")];
    const set = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    act(() => set(inputs[0]!, "5551234"));
    const secrets = [...host.querySelectorAll<HTMLInputElement>('input[type="password"]')];
    expect(secrets).toHaveLength(3);
    act(() => {
      set(secrets[0]!, fakeDaraja.consumerKey);
      set(secrets[1]!, fakeDaraja.consumerSecret);
      set(secrets[2]!, fakeDaraja.passkey);
    });
    await act(async () =>
      [...host.querySelectorAll("button")].find((item) => item.textContent === "Hifadhi")!.click()
    );
    expect(putJson).toHaveBeenCalledWith(
      "/businesses/b1/payment-settings",
      expect.objectContaining({
        mpesa: expect.objectContaining({
          kind: "till",
          number: "5551234",
          ...fakeDaraja
        })
      })
    );
    expect(host.textContent).toContain("Maombi ya M-Pesa yamewashwa.");
    expect(
      [...host.querySelectorAll<HTMLInputElement>('input[type="password"]')].every(
        (input) => input.value === ""
      )
    ).toBe(true);
    act(() => root.unmount());
  });
});
