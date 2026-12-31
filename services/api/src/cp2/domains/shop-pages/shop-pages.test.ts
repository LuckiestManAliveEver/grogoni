import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { nairobiDate, weeklySales } from "./store.js";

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
          "days",
          "debtorCount",
          "grossSales",
          "invoiceCount",
          "kind",
          "lowStockCount",
          "outOfStockCount",
          "outstandingTotal",
          "productCount",
          "topProducts"
        ].sort()
      );

      // Each browser reports an open once; the shelf shows the count.
      const opened1 = await call("POST", `/public/pages/${report.path.slice(3)}/open`, null);
      expect(opened1.json()).toEqual({ opens: 1 });
      await call("POST", `/public/pages/${report.path.slice(3)}/open`, null);
      expect(
        (await call("POST", "/public/pages/not-a-real-token-at-all/open", null)).statusCode
      ).toBe(404);

      // The shelf lists both, newest first, with no link in the list.
      const shelf = (await call("GET", `${base}/pages`, owner)).json().pages;
      expect(shelf.map((item: { kind: string }) => item.kind)).toEqual([
        "weekly-report",
        "stock-count"
      ]);
      expect(shelf.some((item: { path?: string }) => item.path !== undefined)).toBe(false);
      expect(shelf[0]).toMatchObject({ opens: 2 });
      expect(shelf[0].lastOpenedAt).not.toBeNull();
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

  it("lets a helper make a page from chat, only after the owner confirms", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const signup = await app.inject({
        method: "POST",
        url: "/auth/pin/signup",
        payload: { method: "phone", contact: "254700009941", pin: "1771" }
      });
      const header = signup.headers["set-cookie"];
      const owner = (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      const post = (url: string, payload: object) =>
        app.inject({ method: "POST", url, headers: { cookie: owner }, payload });
      const businessId = (await post("/businesses", { name: "Njeri Duka", language: "sw" })).json()
        .business.id as string;
      const turns = `/businesses/${businessId}/runtime/turns`;

      const asked = (await post(turns, { message: "Daftari, nipe ripoti ya wiki" })).json();
      expect(asked.turn.status).toBe("needs_confirmation");
      expect(asked.turn.plan).toMatchObject({
        toolName: "pages.make",
        input: { kind: "weekly-report" },
        approvalReason: { kind: "always_confirmed" }
      });
      // Nothing is made before the owner says yes.
      expect(store.snapshot().shopPages ?? []).toHaveLength(0);

      const confirmed = (
        await post(turns, {
          runtimeSessionId: asked.session.id,
          message: "confirm",
          confirmationToken: asked.turn.plan.confirmationToken
        })
      ).json();
      expect(confirmed.turn.status).toBe("completed");
      expect(confirmed.turn.response).toContain("Your page is ready");
      expect(confirmed.turn.toolResult).toMatchObject({ kind: "weekly-report", madeBy: "dots" });
      const path = confirmed.turn.toolResult.path as string;
      expect(
        (await app.inject({ method: "GET", url: `/public/pages/${path.slice(3)}` })).statusCode
      ).toBe(200);

      // "hesabu ya stock" asks for a stock count.
      const stock = (await post(turns, { message: "tengeneza hesabu ya stock" })).json();
      expect(stock.turn.plan).toMatchObject({
        toolName: "pages.make",
        input: { kind: "stock-count" }
      });
    } finally {
      await app.close();
    }
  });

  it("sums the week's confirmed orders by Nairobi day and names the best sellers", () => {
    const now = new Date("2026-12-11T20:30:00Z"); // 23:30 in Nairobi on the 11th
    const invoice = (
      confirmedAt: string,
      total: number,
      items: [string, string, number][],
      status: "confirmed" | "draft" = "confirmed"
    ) =>
      ({
        status,
        total,
        confirmedAt,
        createdAt: confirmedAt,
        items: items.map(([productId, productName, quantity]) => ({
          productId,
          productName,
          quantity
        }))
      }) as never;
    const week = weeklySales(
      [
        invoice("2026-12-11T19:00:00Z", 500, [["sugar", "Sukari 2kg", 2]]),
        // 22:30 UTC on the 10th is already the 11th in Nairobi.
        invoice("2026-12-10T22:30:00Z", 300, [["unga", "Unga 2kg", 5]]),
        invoice("2026-12-06T09:00:00Z", 200, [["sugar", "Sukari 2kg", 1]]),
        invoice("2026-12-01T09:00:00Z", 900, [["oil", "Mafuta 1L", 9]]), // before the week
        invoice("2026-12-11T09:00:00Z", 999, [["oil", "Mafuta 1L", 9]], "draft")
      ],
      now
    );
    expect(week.days.map((day) => day.date)).toEqual([
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11"
    ]);
    expect(week.days.at(-1)).toEqual({ date: "2026-12-11", total: 800, orders: 2 });
    expect(week.days[1]).toEqual({ date: "2026-12-06", total: 200, orders: 1 });
    expect(week.topProducts).toEqual([
      { name: "Unga 2kg", quantity: 5 },
      { name: "Sukari 2kg", quantity: 3 }
    ]);
    expect(nairobiDate(new Date("2026-12-10T21:00:00Z"))).toBe("2026-12-11");
  });

  it("refuses a tool the owner turned off, from chat, until it is turned back on", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const signup = await app.inject({
        method: "POST",
        url: "/auth/pin/signup",
        payload: { method: "phone", contact: "254700009951", pin: "1771" }
      });
      const header = signup.headers["set-cookie"];
      const owner = (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
        app.inject({
          method,
          url,
          headers: { cookie: owner },
          ...(payload === undefined ? {} : { payload })
        });
      const businessId = (
        await call("POST", "/businesses", { name: "Njeri Duka", language: "sw" })
      ).json().business.id as string;
      const profilePath = `/businesses/${businessId}/agent-profile`;
      const turnOff = async (restrictedActions: string[]) => {
        const profile = (await call("GET", profilePath)).json();
        const saved = await call("PUT", profilePath, {
          ...profile,
          instructionPolicy: { ...profile.instructionPolicy, restrictedActions }
        });
        expect(saved.statusCode).toBe(200);
        expect(saved.json().instructionPolicy.restrictedActions).toEqual(restrictedActions);
      };
      const turns = `/businesses/${businessId}/runtime/turns`;

      // A page already waiting for a yes does not run once the tool is turned off.
      const waiting = (
        await call("POST", turns, { message: "Daftari, nipe ripoti ya wiki" })
      ).json();
      expect(waiting.turn.status).toBe("needs_confirmation");
      await turnOff(["pages.make"]);
      const confirmed = await call("POST", turns, {
        runtimeSessionId: waiting.session.id,
        message: "confirm",
        confirmationToken: waiting.turn.plan.confirmationToken
      });
      expect(confirmed.json().turn?.status ?? "refused").not.toBe("completed");
      expect(store.snapshot().shopPages ?? []).toHaveLength(0);

      const refused = (
        await call("POST", turns, { message: "Daftari, nipe ripoti ya wiki" })
      ).json();
      expect(refused.turn.plan.toolName).toBe("pages.make");
      // Refused before anything waits or runs: no confirmation to give, nothing made.
      expect(refused.turn.status).not.toBe("needs_confirmation");
      expect(refused.turn.plan.confirmationToken).toBeNull();
      expect(refused.turn.response).toContain("turned this tool off");
      expect(refused.turn.plan.validationErrors).toContain(
        "The owner turned this tool off, so I will not use it. Turn it back on in Tools and permissions."
      );
      expect(store.snapshot().shopPages ?? []).toHaveLength(0);

      await turnOff([]);
      const asked = (await call("POST", turns, { message: "Dots, nipe ripoti ya wiki" })).json();
      expect(asked.turn.status).toBe("needs_confirmation");
    } finally {
      await app.close();
    }
  });
});
