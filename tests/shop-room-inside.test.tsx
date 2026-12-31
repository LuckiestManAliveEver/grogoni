// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentJobSummary, ConversationParticipantSummary } from "@grogoni/shared-types";

// Inside the shop room (mockup screen 2): who is here under the title, and helper jobs from this
// chat that wait for the owner, with the same Allow / Refuse calls as Kazi.

const loadAgentJobs = vi.fn();
const allowAgentJob = vi.fn();
const refuseAgentJob = vi.fn();
vi.mock("../apps/web/src/agent-jobs", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadAgentJobs: (...args: unknown[]) => loadAgentJobs(...args),
  allowAgentJob: (...args: unknown[]) => allowAgentJob(...args),
  refuseAgentJob: (...args: unknown[]) => refuseAgentJob(...args)
}));

const { DiscussionMembersButton } = await import("../apps/web/src/DiscussionMembersButton");
const { RoomApprovals, waitingJobsForConversation } = await import("../apps/web/src/RoomApprovals");

function participant(
  role: ConversationParticipantSummary["role"],
  displayName: string | null
): ConversationParticipantSummary {
  return { id: `${role}-${displayName}`, conversationId: "room", role, displayName } as never;
}

function job(overrides: Partial<AgentJobSummary>): AgentJobSummary {
  return {
    turnId: "t1",
    runtimeSessionId: "s",
    conversationId: "room",
    state: "waiting",
    toolName: "procurement.submit",
    label: { en: "Send a supplier order", sw: "Tuma oda kwa msambazaji" },
    risk: "high",
    message: "Tuagize bags tano",
    response: "Tuagize bags 5 kutoka Kariuki Wholesale?",
    createdAt: "2026-12-11T10:20:00Z",
    executedAt: null,
    confirmationToken: "token",
    receipt: null,
    outsideAgent: null,
    ...overrides
  };
}

describe("inside the shop room", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    loadAgentJobs.mockReset();
    allowAgentJob.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("names the people and shows the agent as the three helpers", () => {
    act(() =>
      root.render(
        <DiscussionMembersButton
          participants={[
            participant("account", "Njeri"),
            participant("account", "Otieno"),
            participant("shop", "Mama Njeri's Duka"),
            participant("agent", "Grogoni agent")
          ]}
          onOpen={vi.fn()}
        />
      )
    );
    expect(host.textContent).toBe("Njeri, Otieno, Daftari, Msemaji, Stoo");
    expect(host.querySelectorAll(".discussion-members-helpers svg")).toHaveLength(3);
  });

  it("stays hidden in a chat with only one person", () => {
    act(() =>
      root.render(
        <DiscussionMembersButton
          participants={[participant("account", "Njeri"), participant("agent", "Grogoni agent")]}
          onOpen={vi.fn()}
        />
      )
    );
    expect(host.innerHTML).toBe("");
  });

  it("keeps only this chat's jobs that wait for a yes", () => {
    const jobs = [
      job({}),
      job({ turnId: "other", conversationId: "elsewhere" }),
      job({ turnId: "done", state: "done", confirmationToken: null })
    ];
    expect(waitingJobsForConversation(jobs, "room").map((item) => item.turnId)).toEqual(["t1"]);
  });

  it("shows the helper's ask with its command and allows it", async () => {
    loadAgentJobs.mockResolvedValue([job({}), job({ turnId: "x", conversationId: "other" })]);
    allowAgentJob.mockResolvedValue(undefined);
    await act(async () => root.render(<RoomApprovals businessId="shop-1" conversationId="room" />));
    const cards = host.querySelectorAll(".merchant-job-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.querySelector("code")?.textContent).toBe("/procurement.submit");
    expect(cards[0]!.textContent).toContain("Stoo");
    loadAgentJobs.mockResolvedValue([]);
    await act(async () =>
      (cards[0]!.querySelector(".merchant-allow") as HTMLButtonElement).click()
    );
    expect(allowAgentJob).toHaveBeenCalledWith("shop-1", expect.objectContaining({ turnId: "t1" }));
    expect(host.querySelectorAll(".merchant-job-card")).toHaveLength(0);
  });

  it("shows nothing for a chat outside a shop", async () => {
    await act(async () => root.render(<RoomApprovals businessId={null} conversationId="room" />));
    expect(loadAgentJobs).not.toHaveBeenCalled();
    expect(host.innerHTML).toBe("");
  });
});
