// @vitest-environment jsdom
import { act } from "react";
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvoiceSurface } from "../apps/web/src/InvoiceSurface";
import { SellerWaitingStrip } from "../apps/web/src/SellerWaitingStrip";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const order = (id: string, status: "draft" | "confirmed") =>
  ({
    id,
    businessId: "b1",
    invoiceNumber: `INV-${id}`,
    status,
    customerId: null,
    customerName: "Amina",
    items: [
      {
        id: `${id}-1`,
        invoiceId: id,
        productId: "p1",
        productName: "Maize 50kg bag",
        quantity: 2,
        unitPrice: 3850,
        lineTotal: 7700
      }
    ],
    subtotal: 7700,
    taxRate: 0,
    taxAmount: 0,
    total: 7700,
    confirmedAt: null,
    createdAt: "2026-12-07T08:00:00.000Z",
    updatedAt: "2026-12-07T08:00:00.000Z"
  }) as never;

const emptyForm = {
  id: null,
  customerId: "",
  customerName: "",
  productId: "",
  quantity: "1",
  unitPrice: "0",
  taxRate: "0"
} as never;

function renderInvoices(invoices: never[], onConfirm = vi.fn()) {
  act(() =>
    root.render(
      <InvoiceSurface
        products={[]}
        customers={[]}
        invoices={invoices}
        form={emptyForm}
        preview={null}
        onFormChange={() => {}}
        onPreview={() => {}}
        onSave={() => {}}
        onReset={() => {}}
        onEdit={() => {}}
        onConfirm={onConfirm}
        onPrint={() => {}}
      />
    )
  );
  return onConfirm;
}

describe("the owner's orders", () => {
  it("open on the order waiting to be confirmed, with the new-invoice form folded away", () => {
    const onConfirm = renderInvoices([order("o1", "draft"), order("o2", "confirmed")]);
    const waiting = host.querySelector('[aria-label="Orders waiting for you"]')!;
    expect(waiting.textContent).toContain("1 order is waiting for you");
    expect(waiting.textContent).toContain("Amina");
    expect(waiting.textContent).toContain("2 × Maize 50kg bag");
    // The blank form is still there, folded under "Make a new invoice".
    const details = host.querySelector("details.invoice-new") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('[aria-label="Invoice draft form"]')).not.toBeNull();
    act(() => waiting.querySelector("button")!.click());
    expect(onConfirm).toHaveBeenCalledWith("o1");
  });

  it("show the form first when nothing is waiting", () => {
    renderInvoices([order("o2", "confirmed")]);
    expect(host.querySelector('[aria-label="Orders waiting for you"]')).toBeNull();
    expect(host.querySelector("details.invoice-new")).toBeNull();
    expect(host.querySelector('[aria-label="Invoice draft form"]')).not.toBeNull();
  });
});

describe("the owner's home once they have chatted with their assistant", () => {
  it("still shows orders to confirm and customers waiting for a reply", () => {
    const onOpenOrders = vi.fn();
    const onOpenChats = vi.fn();
    act(() =>
      root.render(
        <SellerWaitingStrip
          invoices={[order("o1", "draft")]}
          conversations={
            [
              { id: "c1", kind: "storefront", hasHumanRecipient: false, unreadCount: 2 },
              { id: "c2", kind: "personal", hasHumanRecipient: true, unreadCount: 1 },
              { id: "c3", kind: "personal", hasHumanRecipient: false, unreadCount: 4 }
            ] as never
          }
          onOpenOrders={onOpenOrders}
          onOpenChats={onOpenChats}
        />
      )
    );
    const [orders, chats] = [...host.querySelectorAll("button")];
    expect(orders!.textContent).toContain("1 order is not confirmed");
    // The shop-link customer and the account holder count; the owner's own assistant does not.
    expect(chats!.textContent).toContain("2 customers are waiting for a reply");
    act(() => orders!.click());
    act(() => chats!.click());
    expect(onOpenOrders).toHaveBeenCalledOnce();
    expect(onOpenChats).toHaveBeenCalledOnce();
  });

  it("shows nothing when nobody is waiting", () => {
    act(() =>
      root.render(
        <SellerWaitingStrip
          invoices={[order("o2", "confirmed")]}
          conversations={[]}
          onOpenOrders={() => {}}
          onOpenChats={() => {}}
        />
      )
    );
    expect(host.innerHTML).toBe("");
  });
});

describe("the owner's contacts", () => {
  it("list customer chats before the Help block", () => {
    const panel = readFileSync("apps/web/src/ConversationListPanel.tsx", "utf8");
    expect(panel.indexOf("orderedConversations.map(")).toBeLessThan(
      panel.indexOf("<HelpConversations")
    );
  });
});
