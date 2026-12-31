// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AgentJobSummary,
  ConversationMessageSummary,
  ConversationView
} from "@grogoni/shared-types";

// The seller canvas's job turns (docs/frontend/frontend.md, "Seller canvas", PR 3): a helper's job
// from another chat comes to the home conversation, where the owner allows, refuses or undoes it.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args),
  fetchFreshJson: vi.fn(),
  getJson: vi.fn(),
  putJson: vi.fn()
}));

const { jobsNeedingTurns, sellerJobClientMessageId, SellerJobTurn, useSellerJobTurns } =
  await import("../apps/web/src/seller-job-turn");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  postJson.mockReset();
});

function render(element: React.ReactElement) {
  if (root === null) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(element));
  return host!;
}

const now = new Date();

function job(overrides: Partial<AgentJobSummary>): AgentJobSummary {
  return {
    turnId: "turn-1",
    runtimeSessionId: "session-1",
    conversationId: "storefront-chat",
    state: "waiting",
    toolName: "product.stock_adjust",
    label: { en: "Adjust stock", sw: "Rekebisha stoo" },
    risk: "low",
    message: "sugar 40",
    response: "Set sugar to 40?",
    createdAt: now.toISOString(),
    executedAt: null,
    confirmationToken: "token-1",
    receipt: null,
    outsideAgent: null,
    ...overrides
  };
}

function view(messages: Partial<ConversationMessageSummary>[] = []): ConversationView {
  return {
    conversation: {
      id: "home-1",
      kind: "personal",
      isPermanentDaemon: true,
      activeShopId: "shop-a"
    } as ConversationView["conversation"],
    participants: [],
    messages: messages as ConversationMessageSummary[]
  };
}

const receipt = {
  changes: [
    {
      entityType: "product",
      entityId: "p-1",
      label: "Sugar",
      field: "quantity",
      before: 10,
      after: 40
    }
  ],
  undo: { kind: "stock_adjust" },
  undoneAt: null
} as unknown as AgentJobSummary["receipt"];

describe("which jobs come to the canvas", () => {
  it("takes today's waiting jobs and receipts from other chats, once each", () => {
    const jobs = [
      job({ turnId: "waiting" }),
      job({ turnId: "done", state: "done", confirmationToken: null, receipt }),
      job({ turnId: "done-no-receipt", state: "done", confirmationToken: null }),
      job({ turnId: "blocked", state: "blocked", confirmationToken: null }),
      job({ turnId: "here", conversationId: "home-1" }),
      job({ turnId: "old", createdAt: "2000-01-01T09:00:00.000Z" }),
      job({ turnId: "shown" })
    ];
    const shown = { content: { type: "seller-job" as const, shopId: "shop-a", turnId: "shown" } };
    expect(jobsNeedingTurns(jobs, view([shown]), "shop-a").map((item) => item.turnId)).toEqual([
      "waiting",
      "done"
    ]);
    expect(jobsNeedingTurns(jobs, null, "shop-a")).toEqual([]);
    expect(sellerJobClientMessageId("turn-9")).toBe("seller-job-turn-9");
  });
});

function Poster(props: { jobs: AgentJobSummary[]; onPosted: (id: string) => void }) {
  useSellerJobTurns({ enabled: true, shopId: "shop-a", view: view(), ...props });
  return null;
}

describe("posting job turns", () => {
  it("posts each job once, oldest first, and reloads the thread once", async () => {
    postJson.mockResolvedValue({});
    const onPosted = vi.fn();
    const jobs = [
      job({ turnId: "newer", createdAt: new Date(now.getTime() + 1000).toISOString() }),
      job({ turnId: "older" })
    ];
    render(<Poster jobs={jobs} onPosted={onPosted} />);
    render(<Poster jobs={jobs} onPosted={onPosted} />);
    await act(async () => {});
    expect(postJson.mock.calls.map(([, body]) => body.clientMessageId)).toEqual([
      "seller-job-older",
      "seller-job-newer"
    ]);
    expect(postJson.mock.calls[0]?.[1]).toMatchObject({
      conversationId: "home-1",
      author: "agent",
      content: { type: "seller-job", shopId: "shop-a", turnId: "older" }
    });
    expect(onPosted).toHaveBeenCalledTimes(1);
  });

  it("still posts the others when one fails", async () => {
    postJson.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({});
    const onPosted = vi.fn();
    render(
      <Poster
        jobs={[
          job({ turnId: "a" }),
          job({ turnId: "b", createdAt: new Date(now.getTime() + 1).toISOString() })
        ]}
        onPosted={onPosted}
      />
    );
    await act(async () => {});
    expect(postJson).toHaveBeenCalledTimes(2);
    expect(onPosted).toHaveBeenCalledWith("home-1");
  });
});

describe("answering a job in the thread", () => {
  it("allows or refuses a waiting job through the same routes as Kazi", async () => {
    postJson.mockResolvedValue({});
    const page = render(<SellerJobTurn businessId="shop-a" turnId="turn-1" jobs={[job({})]} />);
    expect(page.textContent).toContain("sugar 40");
    const [allow, refuse] = [...page.querySelectorAll("button")];
    await act(async () => allow!.click());
    expect(postJson).toHaveBeenCalledWith(
      "/businesses/shop-a/runtime/turns",
      expect.objectContaining({ confirmationToken: "token-1", message: "confirm" }),
      expect.anything()
    );
    await act(async () => refuse!.click());
    expect(postJson).toHaveBeenLastCalledWith(
      "/businesses/shop-a/runtime/approvals/reject",
      expect.objectContaining({ confirmationToken: "token-1" })
    );
  });

  it("shows what changed and undoes it", async () => {
    postJson.mockResolvedValue({ job: job({ state: "done" }) });
    const done = job({ state: "done", confirmationToken: null, receipt });
    const page = render(<SellerJobTurn businessId="shop-a" turnId="turn-1" jobs={[done]} />);
    expect(page.querySelector(".merchant-receipt-changes")?.textContent).toContain("Sugar");
    const undo = page.querySelector<HTMLButtonElement>("button.merchant-undo")!;
    await act(async () => undo.click());
    expect(postJson).toHaveBeenCalledWith(
      "/businesses/shop-a/runtime/jobs/turn-1/undo",
      expect.anything()
    );
  });

  it("is one line when the job is no longer in the list", () => {
    expect(render(<SellerJobTurn businessId="shop-a" turnId="gone" jobs={[]} />).textContent).toBe(
      "A helper's job"
    );
  });

  it("is wired into the shell and the thread", () => {
    const shell = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(shell).toContain("useSellerJobTurns({ ...canvasTurns, jobs: agentJobs });");
    expect(shell).toContain("const waitingJobs = waitingJobCount(agentJobs);");
    expect(thread).toMatch(
      /message\.content\?\.type === "seller-job" &&\s*message\.content\.shopId === businessId \? \(\s*<SellerJobTurn/u
    );
  });
});
