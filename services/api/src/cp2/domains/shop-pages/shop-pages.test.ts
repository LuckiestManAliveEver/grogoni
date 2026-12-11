import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";

describe("shop pages", () => {
  it("makes a snapshot page anyone with the link can open, with no names, until sharing stops", async () => {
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
      const owner = await signUp("254700009931");
      const stranger = await signUp("254700009932");
      const call = (
        method: "GET" | "POST" | "DELETE",
        url: string,
        cookie: string | null,
        payload?: unknown
      ) =>
        app.inject({
          method,
          url,
          headers: cookie ? { cookie } : {},
          ...(payload === undefined ? {} : { payload: payload as object })
        });
      const businessId = (
        await call("POST", "/businesses", owner, { name: "Njeri Duka", language: "sw" })
      ).json().business.id as string;
      const base = `/businesses/${businessId}`;
      await call("POST", `${base}/products`, owner, { name: "Sukari 2kg", quantity: 1 });
      await call("POST", `${base}/products`, owner, { name: "Unga 2kg", quantity: 30 });

      // Only the shop's own owner or manager makes pages; the kind is checked.
      expect(
        (await call("POST", `${base}/pages`, stranger, { kind: "stock-count" })).statusCode
      ).toBeGreaterThanOrEqual(400);
      const badKind = await call("POST", `${base}/pages`, owner, { kind: "everything" });
      expect(badKind.statusCode).toBe(400);

      const made = await call("POST", `${base}/pages`, owner, { kind: "stock-count" });
      expect(made.statusCode).toBe(200);
      const page = made.json();
      expect(page).toMatchObject({ kind: "stock-count", madeBy: "instinct" });
      expect(page.path).toMatch(/^\/p\/[A-Za-z0-9_-]{16,64}$/u);
      const token = (page.path as string).slice(3);

      // The public page: lowest stock first, "low" at 2 or fewer, no cookie needed.
      const opened = await call("GET", `/public/pages/${token}`, null);
      expect(opened.statusCode).toBe(200);
      expect(opened.headers["cache-control"]).toBe("no-store");
      expect(opened.json()).toMatchObject({
        shopName: "Njeri Duka",
        madeBy: "instinct",
        content: {
          kind: "stock-count",
          items: [
            { name: "Sukari 2kg", onHand: 1, low: true },
            { name: "Unga 2kg", onHand: 30, low: false }
          ]
        }
      });

      // The weekly report holds totals only.
      const report = (await call("POST", `${base}/pages`, owner, { kind: "weekly-report" })).json();
      const reportPage = (await call("GET", `/public/pages/${report.path.slice(3)}`, null)).json();
      expect(Object.keys(reportPage.content).sort()).toEqual(
        [
          "collectedTotal",
          "debtorCount",
          "grossSales",
          "invoiceCount",
          "kind",
          "lowStockCount",
          "outOfStockCount",
          "outstandingTotal",
          "productCount"
        ].sort()
      );

      // The shelf lists both, newest first, with no link in the list.
      const shelf = (await call("GET", `${base}/pages`, owner)).json().pages;
      expect(shelf.map((item: { kind: string }) => item.kind)).toEqual([
        "weekly-report",
        "stock-count"
      ]);
      expect(shelf.some((item: { path?: string }) => item.path !== undefined)).toBe(false);
      expect((await call("GET", `${base}/pages`, stranger)).statusCode).toBeGreaterThanOrEqual(400);

      // A new link retires the old one; stopping sharing retires every link.
      const renewed = (await call("POST", `${base}/pages/${page.id}/link`, owner)).json();
      expect((await call("GET", `/public/pages/${token}`, null)).statusCode).toBe(404);
      const newToken = (renewed.path as string).slice(3);
      expect((await call("GET", `/public/pages/${newToken}`, null)).statusCode).toBe(200);
      const stopped = (await call("DELETE", `${base}/pages/${page.id}/link`, owner)).json();
      expect(stopped.sharedSince).toBeNull();
      expect((await call("GET", `/public/pages/${newToken}`, null)).statusCode).toBe(404);

      // Pages survive a restart (snapshot and hydrate), hashed: no token is stored.
      const snapshot = store.snapshot();
      expect(JSON.stringify(snapshot.shopPages)).not.toContain(report.path.slice(3));
      const restored = createCp2Store();
      restored.hydrateSnapshot(snapshot);
      const restoredApp = buildApi({ cp2: { store: restored } });
      expect(
        (await restoredApp.inject({ method: "GET", url: `/public/pages/${report.path.slice(3)}` }))
          .statusCode
      ).toBe(200);
      await restoredApp.close();
    } finally {
      await app.close();
    }
  });
});
