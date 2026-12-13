// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentJobSummary } from "@grogoni/shared-types";

// The merchant shell (docs/frontend/frontend.md, "Merchant bottom bar"; docs/agents/agent-jobs.md):
// bottom bar, Leo, Kazi with receipts and undo, adding a helper and Mimi's switches.

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
const putJson = vi.fn();
const apiCloudFetch = vi.fn();

vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  putJson: (...args: unknown[]) => putJson(...args),
  getJson: vi.fn()
}));
vi.mock("../apps/web/src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiCloudFetch: (...args: unknown[]) => apiCloudFetch(...args)
}));

const { MerchantTabBar, merchantTabFor } = await import("../apps/web/src/MerchantTabBar");
const { ConversationListPanel } = await import("../apps/web/src/ConversationListPanel");
const { SellerToday } = await import("../apps/web/src/SellerToday");
const { AgentJobsPanel, hireJobTools } = await import("../apps/web/src/AgentJobsPanel");
const { HelperQuickSettings } = await import("../apps/web/src/HelperQuickSettings");
const { agentJobTitle, changeValue, groupAgentJobs } = await import("../apps/web/src/agent-jobs");
const { merchantCopy } = await import("../apps/web/src/merchant-copy");
const { createDefaultAgent } = await import("../apps/web/src/owner-app-bootstrap");

const now = new Date("2026-12-06T09:00:00.000Z");
const business = {
  id: "shop-a",
  name: "Mama Wanjiru Duka",
  grogoniId: "grogoni.mama-wanjiru",
  role: "owner"
} as unknown as Parameters<typeof AgentJobsPanel>[0]["business"];
const defaultAgentSettings = createDefaultAgent(business);

function job(overrides: Partial<AgentJobSummary>): AgentJobSummary {
  return {
    turnId: "turn-1",
    runtimeSessionId: "session-1",
    conversationId: null,
    state: "done",
    toolName: "product.stock_adjust",
    label: { en: "Adjust stock", sw: "Rekebisha stoo" },
    risk: "low",
    message: "adjust stock sugar 40",
    response: "Sugar now has 40 in stock.",
    createdAt: now.toISOString(),
    executedAt: now.toISOString(),
    confirmationToken: null,
    receipt: null,
    ...overrides
  };
}

const stockJob = job({
  receipt: {
    toolName: "product.stock_adjust",
    changes: [
      {
        entity: "product",
        entityId: "p1",
        label: "Sugar",
        field: "quantity",
        before: 15,
        after: 40
      }
    ],
    undo: { kind: "product.stock_revert", productId: "p1", quantityBefore: 15, quantityAfter: 40 },
    undoneAt: null,
    undoneBy: null
  }
});
const waitingJob = job({
  turnId: "turn-2",
  state: "waiting",
  toolName: "product.update",
  label: { en: "Update a product", sw: "Badilisha bidhaa" },
  message: "update product sugar ksh 200",
  response: "Change Sugar's price to KES 200?",
  executedAt: null,
  confirmationToken: "token-2"
});

describe("merchant shell", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    for (const mock of [fetchFreshJson, postJson, putJson, apiCloudFetch]) mock.mockReset();
    apiCloudFetch.mockResolvedValue({ tasks: [] });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  const button = (label: string | RegExp) =>
    [...document.querySelectorAll("button")].find((item) =>
      typeof label === "string"
        ? item.textContent?.trim() === label
        : label.test(item.textContent ?? "")
    )!;

  it("renders Leo · Ujumbe · Kazi · Duka · Mimi with both badges, outside the app root", async () => {
    const onSelect = vi.fn();
    await act(async () =>
      root.render(
        <MerchantTabBar
          active="kazi"
          waitingCount={2}
          waitingChats={12}
          onSelect={onSelect}
          language="sw"
        />
      )
    );
    const nav = document.body.querySelector("nav.merchant-tab-bar")!;
    expect(host.contains(nav)).toBe(false);
    expect(document.body.dataset.merchantTabs).toBe("on");
    expect([...nav.querySelectorAll("button")].map((item) => item.textContent)).toEqual([
      "Leo",
      "9+Ujumbe, Wateja 12 wanasubiri jibu",
      "2Kazi, Mambo 2 yanakusubiri",
      "Duka",
      "Mimi"
    ]);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toContain("Kazi");
    await act(async () => button("Duka").click());
    expect(onSelect).toHaveBeenCalledWith("duka");
    await act(async () => button(/^9\+Ujumbe/).click());
    expect(onSelect).toHaveBeenCalledWith("chats");
  });

  it("shows Chats without a badge when no customer waits", async () => {
    await act(async () =>
      root.render(
        <MerchantTabBar active="chats" waitingCount={0} onSelect={vi.fn()} language="en" />
      )
    );
    const nav = document.body.querySelector("nav.merchant-tab-bar")!;
    expect([...nav.querySelectorAll("button")].map((item) => item.textContent)).toEqual([
      "Today",
      "Chats",
      "Jobs",
      "Shop",
      "Me"
    ]);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe("Chats");
  });

  it("lights Chats only while the message list covers the chat, under any open module", () => {
    const base = { jobsOpen: false, shopHubOpen: false, view: "chat", inboxCoversChat: false };
    expect(merchantTabFor(base)).toBe("leo");
    expect(merchantTabFor({ ...base, inboxCoversChat: true })).toBe("chats");
    expect(merchantTabFor({ ...base, view: "home", inboxCoversChat: true })).toBe("chats");
    // A desktop inbox sits beside the chat: Today stays lit.
    expect(merchantTabFor({ ...base, inboxCoversChat: false, view: "home" })).toBe("leo");
    // Modules and the settings page sit over the list, so they win.
    expect(merchantTabFor({ ...base, inboxCoversChat: true, jobsOpen: true })).toBe("kazi");
    expect(merchantTabFor({ ...base, inboxCoversChat: true, shopHubOpen: true })).toBe("duka");
    expect(merchantTabFor({ ...base, inboxCoversChat: true, view: "agent" })).toBe("mimi");
    expect(merchantTabFor({ ...base, inboxCoversChat: true, view: "network" })).toBe("chats");
    expect(merchantTabFor({ ...base, view: "network" })).toBe("leo");
    expect(merchantTabFor({ ...base, inboxCoversChat: true, view: "invoices" })).toBe("leo");
  });

  it("opens the contact book from the message list, but not from the agent session list", async () => {
    const onOpenContactBook = vi.fn();
    const props = {
      showHeading: true,
      isSessionListView: false,
      isAuthenticated: true,
      inboxSearch: "",
      setInboxSearch: vi.fn(),
      isNewConversationOpen: false,
      setIsNewConversationOpen: vi.fn(),
      newRecipient: "",
      setNewRecipient: vi.fn(),
      newConversationTitle: "",
      setNewConversationTitle: vi.fn(),
      isNewSessionOpen: false,
      setIsNewSessionOpen: vi.fn(),
      newSessionTitle: "",
      setNewSessionTitle: vi.fn(),
      liveDraft: "",
      visibleConversations: [],
      activeConversationId: null,
      onCreateConversation: vi.fn(),
      onCreateAgentSession: vi.fn(),
      onRequireSignIn: vi.fn(),
      onEnableNotifications: vi.fn(),
      onSelectConversation: vi.fn(),
      onInboxOpenChange: vi.fn(),
      onOpenContactBook,
      onConversationPreference: vi.fn(),
      openSmsHandoff: vi.fn(),
      openPlatformHandoff: vi.fn(),
      onOpenRecycleBin: vi.fn(),
      deletingConversationId: null,
      setDeletingConversationId: vi.fn(),
      onDeleteConversation: vi.fn()
    };
    await act(async () => root.render(<ConversationListPanel {...props} />));
    await act(async () => button("Contact book").click());
    expect(onOpenContactBook).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<ConversationListPanel {...props} isSessionListView />));
    expect(button("Contact book")).toBeUndefined();
  });

  it("opens Leo on today's numbers and what waits for the owner", async () => {
    const onOpenJobs = vi.fn();
    const onOpenChats = vi.fn();
    const onOpenInvoices = vi.fn();
    const onSell = vi.fn();
    await act(async () =>
      root.render(
        <SellerToday
          businessName="Mama Wanjiru Duka"
          invoices={
            [
              {
                id: "i1",
                status: "confirmed",
                total: 1200,
                createdAt: now.toISOString(),
                confirmedAt: now.toISOString(),
                items: []
              },
              { id: "i2", status: "draft", total: 300, createdAt: now.toISOString(), items: [] }
            ] as never
          }
          products={
            [
              { id: "p1", quantity: 1 },
              { id: "p2", quantity: 30 }
            ] as never
          }
          waitingJobs={1}
          waitingChats={2}
          onOpenChats={onOpenChats}
          onOpenJobs={onOpenJobs}
          onOpenInvoices={onOpenInvoices}
          onOpenCatalogue={vi.fn()}
          onOpenReports={vi.fn()}
          onSell={onSell}
          onProductPhoto={vi.fn()}
          now={now}
          language="en"
        />
      )
    );
    expect(host.textContent).toContain("Mama Wanjiru Duka");
    expect(host.querySelector(".seller-today-numbers dd")?.textContent).toMatch(/1,200/u);
    expect(host.textContent).toContain("4 things are waiting for you");
    expect(host.textContent).toContain("2 customers are waiting for a reply");
    expect(host.textContent).toContain("Your helper is asking you");
    expect(host.textContent).toContain("1 order is not confirmed");
    expect(host.textContent).toContain("1 product is running out");
    await act(async () => button(/^Your helper is asking you/u).click());
    expect(onOpenJobs).toHaveBeenCalled();
    await act(async () => button(/order is not confirmed/u).click());
    expect(onOpenInvoices).toHaveBeenCalled();
    await act(async () => button(/waiting for a reply/u).click());
    expect(onOpenChats).toHaveBeenCalled();
    await act(async () => button("Sell now").click());
    expect(onSell).toHaveBeenCalled();
  });

  it("shows what happened while the owner was away, from where they last looked", async () => {
    localStorage.setItem("grogoni:leo-seen:shop-a", "2026-12-05T20:00:00.000Z");
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.includes("/credit-requests") ? [] : briefing
    );
    const briefing = {
      businessId: "shop-a",
      since: "2026-12-05T20:00:00.000Z",
      until: now.toISOString(),
      customersAnswered: 14,
      helperReplies: 20,
      customersWriting: 16,
      newOrders: 3,
      unconfirmedOrders: 1,
      paidOrders: 2,
      paidAmount: 4500
    };
    await act(async () =>
      root.render(
        <SellerToday
          businessName="Mama Wanjiru Duka"
          businessId="shop-a"
          invoices={[]}
          products={[]}
          waitingJobs={0}
          onOpenJobs={vi.fn()}
          onOpenInvoices={vi.fn()}
          onOpenCatalogue={vi.fn()}
          onOpenReports={vi.fn()}
          onSell={vi.fn()}
          onProductPhoto={vi.fn()}
          now={now}
          language="sw"
        />
      )
    );
    expect(fetchFreshJson).toHaveBeenCalledWith(
      "/businesses/shop-a/briefing?since=2026-12-05T20%3A00%3A00.000Z"
    );
    const away = host.querySelector(".seller-today-away")!;
    expect(away.textContent).toContain("Ukiwa mbali");
    expect(away.textContent).toContain("wateja wamejibiwa14");
    expect(away.textContent).toMatch(/4,500/u);
    expect(away.textContent).toContain(
      "Msaidizi amejibu wateja 14. Oda 1 mpya inasubiri uthibitishe."
    );
    // Seen: the next visit starts here.
    expect(localStorage.getItem("grogoni:leo-seen:shop-a")).toBe(now.toISOString());
  });

  it("asks the owner about pay-later with the customer's record, and decides in place", async () => {
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.includes("/credit-requests")
        ? [
            {
              id: "cr-1",
              businessId: "shop-a",
              customerId: "c1",
              customerName: "Mama Akinyi",
              invoiceId: null,
              buyerAccountId: null,
              amount: 1500,
              dueAt: "2026-12-13T09:00:00.000Z",
              status: "pending",
              requestedBy: "buyer",
              note: null,
              decidedAt: null,
              decidedByUserId: null,
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
              record: { approved: 6, paidOnTime: 6, paidLate: 0, overdue: 0, declined: 0 }
            }
          ]
        : { customersAnswered: 0, newOrders: 0, paidAmount: 0 }
    );
    postJson.mockResolvedValue({ id: "cr-1", status: "approved" });
    await act(async () =>
      root.render(
        <SellerToday
          businessName="Mama Wanjiru Duka"
          businessId="shop-a"
          invoices={[]}
          products={[]}
          waitingJobs={0}
          onOpenJobs={vi.fn()}
          onOpenInvoices={vi.fn()}
          onOpenCatalogue={vi.fn()}
          onOpenReports={vi.fn()}
          onSell={vi.fn()}
          onProductPhoto={vi.fn()}
          now={now}
          language="sw"
        />
      )
    );
    expect(fetchFreshJson).toHaveBeenCalledWith(
      "/businesses/shop-a/credit-requests?status=pending"
    );
    expect(host.textContent).toContain("Mama Akinyi anaomba mkopo wa");
    expect(host.textContent).toContain("kwa siku 7");
    expect(host.textContent).toContain("Amelipa kwa wakati mara 6 kati ya 6");
    await act(async () => button("Ruhusu").click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/credit-requests/cr-1/decision", {
      decision: "approve"
    });
    expect(host.textContent).not.toContain("Mama Akinyi anaomba");
    expect(host.textContent).toContain("Umeruhusu.");
  });

  it("titles jobs by the record they changed and groups today's work", () => {
    const copy = merchantCopy("en");
    expect(agentJobTitle(stockJob, copy, "en")).toBe("Sugar · Stock");
    expect(agentJobTitle(waitingJob, copy, "en")).toBe("Update a product");
    const yesterday = job({
      turnId: "old",
      executedAt: "2026-12-05T09:00:00.000Z",
      createdAt: "2026-12-05T09:00:00.000Z"
    });
    const grouped = groupAgentJobs([waitingJob, stockJob, yesterday], now);
    expect(grouped.waiting.map((item) => item.turnId)).toEqual(["turn-2"]);
    expect(grouped.doneToday.map((item) => item.turnId)).toEqual(["turn-1"]);
    expect(grouped.earlier.map((item) => item.turnId)).toEqual(["old"]);
  });

  it("formats invoice receipt totals as money", () => {
    expect(
      changeValue(
        {
          entity: "invoice",
          entityId: "inv",
          label: "INV-42",
          field: "total",
          before: null,
          after: 1250
        },
        1250
      )
    ).toMatch(/1,250/u);
  });

  it("lets the owner allow a waiting job, then open a receipt and undo it", async () => {
    fetchFreshJson.mockResolvedValue({
      jobs: [waitingJob, { ...stockJob, executedAt: new Date().toISOString() }]
    });
    postJson.mockResolvedValue({});
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-a/runtime/jobs");
    expect(host.textContent).toContain("Waiting for you (1)");
    expect(host.textContent).toContain("Done today (1)");
    expect(host.textContent).not.toMatch(/session|turn|runtime/iu);

    await act(async () => button("Allow").click());
    expect(postJson).toHaveBeenCalledWith(
      "/businesses/shop-a/runtime/turns",
      { runtimeSessionId: "session-1", message: "confirm", confirmationToken: "token-2" },
      { timeoutMs: 90_000 }
    );

    await act(async () => button(/Sugar · Stock/u).click());
    expect(host.querySelector(".merchant-receipt-changes")?.textContent).toMatch(
      /15\s*→\s*to\s*40/u
    );
    postJson.mockResolvedValueOnce({
      job: { ...stockJob, receipt: { ...stockJob.receipt!, undoneAt: now.toISOString() } }
    });
    await act(async () => button("Undo").click());
    expect(postJson).toHaveBeenLastCalledWith("/businesses/shop-a/runtime/jobs/turn-1/undo", {});
    expect(host.textContent).toContain("This was undone.");
  });

  it("refuses a waiting job through the approvals endpoint", async () => {
    fetchFreshJson.mockResolvedValue({ jobs: [waitingJob] });
    postJson.mockResolvedValue({ status: "REJECTED" });
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    await act(async () => button("Refuse").click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/runtime/approvals/reject", {
      runtimeSessionId: "session-1",
      confirmationToken: "token-2"
    });
  });

  it("shows the team summary to owners but does not request it for cashiers", async () => {
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.includes("scope=team")
        ? {
            team: {
              done: 3,
              blocked: 1,
              recent: [
                {
                  label: { en: "Update a product", sw: "Badilisha bidhaa" },
                  state: "done",
                  occurredAt: now.toISOString()
                }
              ]
            }
          }
        : { jobs: [] }
    );
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    expect(host.textContent).toContain("3 completed · 1 could not finish");
    expect(host.textContent).toContain("Update a product · Done");
    fetchFreshJson.mockClear();
    const cashier = { ...business, role: "cashier" };
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={cashier}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    expect(host.textContent).not.toContain("Team work");
    expect(fetchFreshJson.mock.calls.some(([path]) => String(path).includes("scope=team"))).toBe(
      false
    );
  });

  it("refreshes active work on task updates and opens its conversation", async () => {
    fetchFreshJson.mockResolvedValue({ jobs: [] });
    apiCloudFetch.mockResolvedValue({
      tasks: [
        {
          id: "task-1",
          status: "running",
          payload: {
            kind: "agent",
            message: "Count stock",
            conversation: { id: "chat-1", kind: "reply" }
          }
        }
      ]
    });
    const onOpenConversation = vi.fn();
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={onOpenConversation}
          language="en"
        />
      )
    );
    await act(async () => button("Open the chat").click());
    expect(onOpenConversation).toHaveBeenCalledWith("chat-1");
    fetchFreshJson.mockClear();
    await act(async () => window.dispatchEvent(new Event("grogoni:daemon-task-updated")));
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-a/runtime/jobs");
  });

  it("refreshes jobs after a runtime change in the same shop", async () => {
    const { invalidateApiCacheForMutation } = await import("../apps/web/src/api-request-cache");
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.includes("scope=team") ? { team: { done: 0, blocked: 0, recent: [] } } : { jobs: [] }
    );
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    fetchFreshJson.mockClear();
    await act(async () => invalidateApiCacheForMutation("/businesses/shop-a/runtime/turns"));
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-a/runtime/jobs");
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-a/runtime/jobs?scope=team");
  });

  it("does not replace a newer job refresh with an older response", async () => {
    let resolveOld!: (value: { jobs: AgentJobSummary[] }) => void;
    const oldRequest = new Promise<{ jobs: AgentJobSummary[] }>((resolve) => {
      resolveOld = resolve;
    });
    fetchFreshJson.mockImplementation((path: string) =>
      path.includes("scope=team") ? Promise.resolve({ team: { done: 0, blocked: 0 } }) : oldRequest
    );
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={vi.fn()}
          onOpenConversation={vi.fn()}
          language="en"
        />
      )
    );
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.includes("scope=team") ? { team: { done: 0, blocked: 0 } } : { jobs: [waitingJob] }
    );
    await act(async () => window.dispatchEvent(new Event("grogoni:daemon-task-updated")));
    expect(host.textContent).toContain("Waiting for you (1)");
    await act(async () => resolveOld({ jobs: [] }));
    expect(host.textContent).toContain("Waiting for you (1)");
  });

  it("adds a helper as standing grants saved through the agent profile", async () => {
    fetchFreshJson.mockResolvedValue({ jobs: [] });
    putJson.mockImplementation(async (_path: string, body: Record<string, unknown>) => ({
      ...body
    }));
    const onAgentChange = vi.fn();
    await act(async () =>
      root.render(
        <AgentJobsPanel
          business={business}
          agent={defaultAgentSettings}
          onAgentChange={onAgentChange}
          onOpenConversation={vi.fn()}
          initialView="hire"
          language="en"
        />
      )
    );
    await act(async () => button("Keep stock records").click());
    await act(async () => button("Start the job").click());
    expect(putJson).toHaveBeenCalledTimes(1);
    const [path, body] = putJson.mock.calls[0] as [
      string,
      { instructionPolicy: { standingDelegations: { toolName: string }[] } }
    ];
    expect(path).toBe("/businesses/shop-a/agent-profile");
    expect(body.instructionPolicy.standingDelegations.map((grant) => grant.toolName)).toEqual(
      hireJobTools.stock
    );
  });

  it("saves a Mimi switch on tap as one profile update", async () => {
    putJson.mockImplementation(async (_path: string, body: Record<string, unknown>) => body);
    await act(async () =>
      root.render(
        <HelperQuickSettings
          business={business}
          agent={{ ...defaultAgentSettings, status: "draft" }}
          onAgentChange={vi.fn()}
          language="en"
        />
      )
    );
    const answer = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Answer customers for me"))!
      .querySelector("input")!;
    expect(answer.checked).toBe(false);
    await act(async () => answer.click());
    expect(putJson).toHaveBeenCalledWith(
      "/businesses/shop-a/agent-profile",
      expect.objectContaining({ status: "active" })
    );
  });
});
