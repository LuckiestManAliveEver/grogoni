// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Offers to the right people (seller canvas screen 6, docs/commerce/offers.md).

const postJson = vi.fn();
const getJson = vi.fn();
const fetchFreshJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  getJson: (...args: unknown[]) => getJson(...args)
}));

const { OfferComposer } = await import("../apps/web/src/OfferComposer");

const audience = (count: number) => ({
  filter: {},
  recipients: Array.from({ length: count }, (_, index) => ({
    customerId: `c${index}`,
    name: `Mteja ${index}`,
    channel: index === 0 ? "whatsapp" : "native_sms"
  })),
  byChannel: count === 0 ? {} : { whatsapp: 1, ...(count > 1 ? { native_sms: count - 1 } : {}) },
  unreachable: 1,
  overLimit: 0,
  limit: 100
});

describe("offer composer", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    postJson.mockReset();
    getJson.mockReset();
    fetchFreshJson.mockReset();
    fetchFreshJson.mockImplementation(async (path: string) =>
      audience(path.includes("productId=unga") ? 3 : 0)
    );
    getJson.mockResolvedValue([{ id: "unga", name: "Unga 2kg" }]);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
  const setValue = (element: HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLSelectElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
    );
  };

  it("shows who will get the offer and on which channel before sending", async () => {
    postJson.mockResolvedValue({ offerId: "x", sent: 3, failed: [] });
    act(() => root.render(<OfferComposer businessId="b1" language="sw" />));
    await flush();
    expect(host.textContent).toContain("Bado hakuna mteja");
    const send = host.querySelector<HTMLButtonElement>(".offer-send")!;
    expect(send.disabled).toBe(true);

    act(() => setValue(host.querySelector("select")!, "unga"));
    await flush();
    expect(fetchFreshJson).toHaveBeenLastCalledWith(
      "/businesses/b1/offers/audience?productId=unga&withinDays=30"
    );
    expect(host.textContent).toContain("Wateja 3 wataipata");
    expect(host.textContent).toContain("WhatsApp 1 · SMS 2");
    expect(host.textContent).toContain("1 wasio na simu");
    expect(send.disabled).toBe(true);

    act(() => setValue(host.querySelector("textarea")!, "Unga 140 wiki hii"));
    expect(send.textContent).toBe("Tuma kwa 3");
    await act(async () => send.click());
    await flush();
    expect(postJson).toHaveBeenCalledTimes(1);
    const [path, body] = postJson.mock.calls.at(-1)!;
    expect(path).toBe("/businesses/b1/offers");
    expect(body).toMatchObject({ text: "Unga 140 wiki hii", filter: { productId: "unga" } });
    expect(typeof body.offerId).toBe("string");
    expect(host.textContent).toContain("Imetumwa kwa 3.");
  });
});
