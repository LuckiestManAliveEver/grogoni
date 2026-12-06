import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { buildBuyerHome } from "./buyer-home.js";

const order = (
  id: string,
  businessId: string,
  createdAt: string,
  items: [string, number][],
  status = "requested"
) =>
  ({
    id,
    businessId,
    buyerAccountId: "a1",
    invoiceId: `inv-${id}`,
    status,
    createdAt,
    updatedAt: createdAt,
    items: items.map(([productId, quantity]) => ({
      productId,
      productName: productId,
      unit: "pc",
      quantity,
      unitPrice: 10
    }))
  }) as never;

describe("buyer home", () => {
  it("offers the last basket at today's prices, the usual per shop, and what is owed", () => {
    const home = buildBuyerHome({
      orders: [
        order("o1", "b1", "2026-11-01T08:00:00Z", [["unga", 2]]),
        order("o2", "b1", "2026-11-20T08:00:00Z", [
          ["unga", 3],
          ["sukari", 1]
        ]),
        order("o3", "b2", "2026-11-25T08:00:00Z", [["maziwa", 4]]),
        order("o4", "b2", "2026-11-26T08:00:00Z", [["mkate", 1]], "cancelled")
      ],
      checkouts: [
        {
          id: "k1",
          createdAt: "2026-11-01T08:00:00Z",
          handoffs: [{ kind: "catalogue", orderId: "o1" }]
        },
        {
          id: "k2",
          createdAt: "2026-11-25T08:00:00Z",
          handoffs: [
            { kind: "catalogue", orderId: "o2" },
            { kind: "catalogue", orderId: "o3" }
          ]
        }
      ] as never,
      businesses: new Map([
        ["b1", { id: "b1", name: "Duka la Mama", grogoniId: "mama" }],
        ["b2", { id: "b2", name: "Maziwa Fresh", grogoniId: "maziwa" }]
      ]) as never,
      products: new Map([
        [
          "unga",
          { id: "unga", businessId: "b1", name: "Unga 2kg", sellingPrice: 150, quantity: 9 }
        ],
        [
          "sukari",
          { id: "sukari", businessId: "b1", name: "Sukari", sellingPrice: 160, quantity: 0 }
        ]
      ]) as never,
      invoices: new Map([
        [
          "inv-o2",
          {
            id: "inv-o2",
            invoiceNumber: "INV-2",
            status: "confirmed",
            total: 600,
            createdAt: "2026-11-20T08:00:00Z"
          }
        ],
        [
          "inv-o3",
          {
            id: "inv-o3",
            invoiceNumber: "INV-3",
            status: "draft",
            total: 200,
            createdAt: "2026-11-25T08:00:00Z"
          }
        ]
      ]) as never,
      payments: [{ invoiceId: "inv-o2", amount: 250 }] as never
    });
    expect(home.lastBasket?.checkoutId).toBe("k2");
    expect(home.lastBasket?.items).toEqual([
      expect.objectContaining({
        productId: "unga",
        title: "Unga 2kg",
        quantity: 3,
        price: 150,
        available: true
      }),
      expect.objectContaining({ productId: "sukari", available: false }),
      expect.objectContaining({ productId: "maziwa", price: null, available: false })
    ]);
    expect(home.shops.map((shop) => [shop.name, shop.orderCount])).toEqual([
      ["Maziwa Fresh", 1],
      ["Duka la Mama", 2]
    ]);
    expect(home.shops[1]!.usualItems.map((item) => [item.productId, item.quantity])).toEqual([
      ["unga", 3],
      ["sukari", 1]
    ]);
    expect(home.debts).toEqual([
      expect.objectContaining({ invoiceNumber: "INV-2", balance: 350, agentId: "mama" })
    ]);
    expect(home.totalOwed).toBe(350);
  });

  it("reads only the signed-in buyer's own orders", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const signUp = async (phone: string) => {
        const response = await app.inject({
          method: "POST",
          url: "/auth/pin/signup",
          payload: { method: "phone", contact: phone, pin: "1771" }
        });
        const header = response.headers["set-cookie"];
        return (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      };
      const owner = await signUp("254700009801");
      const buyer = await signUp("254700009802");
      const other = await signUp("254700009803");
      const call = (method: "GET" | "POST", url: string, cookie: string, payload?: object) =>
        app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
      const businessId = (
        await call("POST", "/businesses", owner, { name: "Duka Home", language: "sw" })
      ).json().business.id as string;
      await call("POST", `/businesses/${businessId}/products`, owner, {
        name: "Unga Jogoo 2kg",
        quantity: 10,
        sellingPrice: 150
      });

      // A buyer's shop chat knows the shop by its business id; the public storefront answers to it.
      const byId = await app.inject({ method: "GET", url: `/public/storefronts/${businessId}` });
      expect(byId.statusCode, byId.body).toBe(200);
      expect(byId.json()).toMatchObject({ businessName: "Duka Home" });
      expect(
        (await app.inject({ method: "GET", url: "/public/storefronts/no-such-shop" })).statusCode
      ).toBe(404);

      expect((await call("GET", "/buy/home", buyer)).json()).toEqual({
        lastBasket: null,
        shops: [],
        orders: [],
        debts: [],
        totalOwed: 0
      });
      const search = await call("GET", "/buy/search?query=jogoo", buyer);
      const result = search.json().results[0];
      expect(result, search.body).toMatchObject({ sourceKind: "catalogue" });
      const checkout = await call("POST", "/buy/checkout", buyer, {
        items: [{ ...result, quantity: 2 }]
      });
      expect(checkout.statusCode, checkout.body).toBe(200);

      const home = (await call("GET", "/buy/home", buyer)).json();
      expect(home.lastBasket.items).toEqual([
        expect.objectContaining({
          title: "Unga Jogoo 2kg",
          quantity: 2,
          price: 150,
          available: true
        })
      ]);
      expect(home.shops).toEqual([expect.objectContaining({ name: "Duka Home", orderCount: 1 })]);
      expect(home.orders).toEqual([
        expect.objectContaining({
          businessName: "Duka Home",
          total: 300,
          balance: 300,
          confirmed: false
        })
      ]);
      expect((await call("GET", "/buy/home", other)).json().shops).toEqual([]);
      expect((await app.inject({ method: "GET", url: "/buy/home" })).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
