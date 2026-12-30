import { describe, expect, it } from "vitest";
import type { AgentStandingDelegation, RuntimeToolName } from "../packages/shared-types/src";
import {
  runtimeApprovalReason,
  runtimeApprovalReasonSentence
} from "../services/api/src/cp2/domains/agent-runtime/standing-delegations";
import { createRuntimeResponse } from "../services/api/src/cp2/domains/agent-runtime/shared";

// Why an action waits for a person (docs/agents/delegated-authority.md, "Why it asks").

const now = new Date("2026-12-04T08:00:00.000Z");
const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
const grant = (overrides: Partial<AgentStandingDelegation>): AgentStandingDelegation => ({
  id: "grant",
  toolName: "invoice.draft" as RuntimeToolName,
  maxAmount: null,
  maxQuantity: null,
  expiresAt: at(30),
  grantedBy: "owner",
  grantedAt: at(-1),
  ...overrides
});
const reason = (grants: AgentStandingDelegation[], tool = "invoice.draft", grantsCanApply = true) =>
  runtimeApprovalReason(
    { standingDelegations: grants },
    tool as RuntimeToolName,
    grantsCanApply,
    now
  );

describe("runtime approval reasons", () => {
  it("says a money or messaging tool always needs a person, whatever is granted", () => {
    for (const tool of ["payment.record", "messaging.send", "commerce.checkout", "product.delete"])
      expect(reason([grant({ toolName: tool as RuntimeToolName })], tool)).toEqual({
        kind: "always_confirmed"
      });
  });

  it("says when a grant cannot apply in this conversation", () => {
    expect(reason([grant({})], "invoice.draft", false)).toEqual({ kind: "this_conversation" });
  });

  it("tells apart no grant, an ended grant, and a call above the limits", () => {
    expect(reason([grant({ toolName: "customer.create" as RuntimeToolName })])).toEqual({
      kind: "no_standing_grant"
    });
    expect(
      reason([grant({ expiresAt: at(-3) }), grant({ id: "older", expiresAt: at(-9) })])
    ).toEqual({ kind: "standing_grant_ended", endedAt: at(-3) });
    // Several live grants: the most generous one is named, since the call was above even that.
    expect(
      reason([
        grant({ id: "small", maxAmount: 1000, maxQuantity: 5 }),
        grant({ id: "large", maxAmount: 5000, maxQuantity: 2 }),
        grant({ id: "ended", maxAmount: null, expiresAt: at(-1) })
      ])
    ).toEqual({ kind: "over_standing_limit", maxAmount: 5000, maxQuantity: 2 });
  });

  it("puts one plain sentence in the reply, naming limits but no tool internals", () => {
    expect(
      runtimeApprovalReasonSentence({
        kind: "over_standing_limit",
        maxAmount: 30000,
        maxQuantity: null
      })
    ).toBe("This is above the limit for doing it without asking (an amount of 30,000).");
    expect(runtimeApprovalReasonSentence({ kind: "standing_grant_ended", endedAt: at(-3) })).toBe(
      "The permission to do this without asking ended on 2026-12-01."
    );
    const reply = createRuntimeResponse({
      plan: {
        id: "plan",
        toolName: "payment.record" as RuntimeToolName,
        risk: "high",
        requiresConfirmation: true,
        status: "needs_confirmation",
        input: {},
        validationErrors: [],
        confirmationToken: "token",
        executedAt: null,
        approvalReason: { kind: "always_confirmed" }
      },
      proposalReason: "",
      toolResult: null,
      verification: {
        ok: true,
        requiresConfirmation: true,
        confirmationSatisfied: false,
        roleAllowed: true,
        rateLimited: false,
        errors: []
      }
    });
    expect(reply).toBe(
      "Ready to record payment. Tap Confirm and I will do it. This kind of action always needs a person to confirm."
    );
  });
});
