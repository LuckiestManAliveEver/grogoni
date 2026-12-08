import { describe, expect, it } from "vitest";
import type { RuntimeSessionSummary, RuntimeTurnSummary } from "@grogoni/shared-types";
import { listTeamAgentJobCounts } from "../services/api/src/cp2/domains/agent-runtime/agent-jobs";
import type { AgentRuntimeDomainDeps } from "../services/api/src/cp2/domains/agent-runtime/store";

const sessions = new Map([
  ["s1", { id: "s1", businessId: "shop", userId: "u1" } as RuntimeSessionSummary],
  ["s2", { id: "s2", businessId: "shop", userId: "u2" } as RuntimeSessionSummary],
  ["s3", { id: "s3", businessId: "other", userId: "u3" } as RuntimeSessionSummary]
]);
function turn(id: string, sessionId: string, businessId: string, status: string) {
  return {
    id,
    sessionId,
    businessId,
    status,
    createdAt: "2026-12-06T09:00:00Z",
    message: "private",
    response: "private",
    plan: {
      toolName: "product.update",
      executedAt: status === "completed" ? "2026-12-06T09:00:00Z" : null,
      confirmationToken: "secret"
    }
  } as RuntimeTurnSummary;
}
const turns = new Map([
  ["t1", turn("t1", "s1", "shop", "completed")],
  ["t2", turn("t2", "s2", "shop", "blocked")],
  ["t3", turn("t3", "s3", "other", "completed")],
  ["t4", turn("t4", "s2", "shop", "needs_confirmation")]
]);
const input = { sessionId: "login", businessId: "shop", now: new Date("2026-12-06T09:01:00Z") };
function deps(role: string) {
  return {
    requireAuthorizedSession: () => ({ user: { id: "u1" } }),
    requireMembership: () => ({ role })
  } as unknown as AgentRuntimeDomainDeps;
}
describe("team agent work counts", () => {
  it("lets managers see only aggregate completed and blocked work for their shop", () => {
    const summary = listTeamAgentJobCounts(deps("manager"), turns, sessions, input);
    expect(summary).toMatchObject({ done: 1, blocked: 1 });
    expect(summary.recent.map((item) => item.state)).toEqual(["done", "blocked"]);
    expect(JSON.stringify(summary)).not.toMatch(/private|secret|u1|u2|s1|s2/);
  });
  it("rejects other staff roles", () => {
    expect(() => listTeamAgentJobCounts(deps("cashier"), turns, sessions, input)).toThrow(
      /owners and managers/
    );
  });
  it("counts beyond the personal job list limit while returning only 20 recent rows", () => {
    const manyTurns = new Map(
      Array.from({ length: 75 }, (_, index) => {
        const id = `job-${index}`;
        return [id, turn(id, "s1", "shop", "completed")] as const;
      })
    );
    const summary = listTeamAgentJobCounts(deps("owner"), manyTurns, sessions, input);
    expect(summary.done).toBe(75);
    expect(summary.recent).toHaveLength(20);
    expect(JSON.stringify(summary)).not.toMatch(/private|secret|job-|s1/);
  });
});
