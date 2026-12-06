// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The helper's draft above the composer in a customer chat (seller canvas screens 3 and 4).

const postJson = vi.fn();
const transcribeRecording = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args)
}));
vi.mock("../apps/web/src/messaging/voice-speech", () => ({
  postVoice: vi.fn(),
  transcribeRecording: (...args: unknown[]) => transcribeRecording(...args)
}));
vi.mock("../apps/web/src/merchant-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  merchantLanguage: () => "sw"
}));

const { HelperSuggestion } = await import("../apps/web/src/HelperSuggestion");

const products = [
  { id: "unga", name: "Unga Pembe 2kg", unit: "pc", quantity: 30, sellingPrice: 180 },
  { id: "sukari", name: "Sukari 1kg", unit: "pc", quantity: 40, sellingPrice: 160 }
] as never;

describe("helper suggestion", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    postJson.mockReset();
    transcribeRecording.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;

  it("drafts a reply and an order the owner can change, use and make", async () => {
    const onUseReply = vi.fn();
    postJson.mockImplementation(async (path: string) =>
      path.endsWith("/pay-link")
        ? { path: "/pay/tok_abcdefghijklmnopqrstuvwxyz" }
        : { id: "inv-7", invoiceNumber: "INV-7", total: 1340 }
    );
    await act(async () =>
      root.render(
        <HelperSuggestion
          businessId="shop-a"
          products={products}
          messages={[{ id: "m1", author: "contact", body: "Nipe unga 2 na sukari 5" }] as never}
          onUseReply={onUseReply}
        />
      )
    );
    expect(host.textContent).toContain("Msaidizi anapendekeza");
    await act(async () => button("+").click());
    await act(async () => button("Tumia jibu hili").click());
    expect(onUseReply).toHaveBeenCalledWith(expect.stringContaining("Sawa! Unga Pembe 2kg × 2"));
    await act(async () => button("Tengeneza oda").click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/invoices", {
      items: [
        { productId: "unga", quantity: 3, unitPrice: 180 },
        { productId: "sukari", quantity: 5, unitPrice: 160 }
      ],
      source: "GROGONI_CHAT"
    });
    expect(host.textContent).toContain("Oda INV-7 imetengenezwa");
    // Confirm and send a pay link (docs/commerce/pay-links.md).
    await act(async () => button("Thibitisha, tuma kiungo cha kulipa").click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/invoices/inv-7/confirm", {});
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/invoices/inv-7/pay-link", {});
    expect(onUseReply).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^Oda INV-7: .*1,340.*\. Lipa kwa M-Pesa hapa: http.*\/pay\/tok_abcdefghijklmnopqrstuvwxyz$/u
      )
    );
  });

  it("stays out of the way once the shop answered, and turns a voice note into text on tap", async () => {
    await act(async () =>
      root.render(
        <HelperSuggestion
          businessId="shop-a"
          products={products}
          messages={
            [
              { id: "m1", author: "contact", body: "Nipe unga 2" },
              { id: "m2", author: "merchant", body: "Sawa" }
            ] as never
          }
          onUseReply={vi.fn()}
        />
      )
    );
    expect(host.textContent).toBe("");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Blob(["audio"], { type: "audio/ogg" })))
    );
    transcribeRecording.mockResolvedValue("nataka sukari tatu");
    await act(async () =>
      root.render(
        <HelperSuggestion
          businessId="shop-a"
          products={products}
          messages={
            [
              {
                id: "m3",
                author: "contact",
                body: "",
                attachments: [
                  {
                    id: "a1",
                    name: "voice.ogg",
                    type: "audio/ogg",
                    size: 5,
                    category: "audio",
                    downloadUrl: "/v1/attachments/a1"
                  }
                ]
              }
            ] as never
          }
          onUseReply={vi.fn()}
        />
      )
    );
    await act(async () => button("Geuza sauti kuwa maandishi").click());
    expect(transcribeRecording).toHaveBeenCalled();
    expect(host.textContent).toContain("Sukari 1kg × 3");
  });
});
