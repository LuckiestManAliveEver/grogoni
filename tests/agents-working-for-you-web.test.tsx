// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentInstructions, McpAccessTokenSummary } from "../packages/shared-types/src";

const api = vi.hoisted(() => ({
  getJson: vi.fn(),
  deleteJson: vi.fn()
}));
vi.mock("../apps/web/src/api-helpers", () => api);

import {
  AgentsWorkingForYouPanel,
  activeStandingGrants,
  connectedAgentsForShop,
  shopAgentLimits
} from "../apps/web/src/AgentsWorkingForYouPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = new Date("2026-12-04T12:00:00.000Z");
const day = 86_400_000;
const at = (days: number) => new Date(now.getTime() + days * day).toISOString();

const policy = (overrides: Partial<AgentInstructions> = {}) =>
  ({
    negotiationAllowed: true,
    maximumDiscountPercent: 5,
    creditSalesAllowed: false,
    maximumCreditDays: 0,
    substituteOutOfStockAllowed: false,
    standingDelegations: [
      {
        id: "late",
        toolName: "invoice.draft",
        maxAmount: null,
        maxQuantity: null,
        expiresAt: at(60),
        grantedBy: "owner",
        grantedAt: at(-1)
      },
      {
        id: "soon",
        toolName: "customer.create",
        maxAmount: null,
        maxQuantity: 5,
        expiresAt: at(10),
        grantedBy: "owner",
        grantedAt: at(-1)
      },
      {
        id: "gone",
        toolName: "supplier.create",
        maxAmount: null,
        maxQuantity: null,
        expiresAt: at(-2),
        grantedBy: "owner",
        grantedAt: at(-30)
      }
    ],
    ...overrides
  }) as AgentInstructions;

const token = (overrides: Partial<McpAccessTokenSummary>): McpAccessTokenSummary => ({
  id: "token-1",
  accountId: "account-1",
  name: "Bei-Scout",
  scopes: ["mcp:read", "mcp:act"],
  shopId: "shop-1",
  createdAt: at(-5),
  expiresAt: at(30),
  lastUsedAt: at(-1),
  revokedAt: null,
  ...overrides
});

describe("agents working for you (rules)", () => {
  it("states the shop agent's own limits in the owner's numbers", () => {
    expect(shopAgentLimits(policy())).toEqual([
      "Negotiates up to 5% off",
      "No credit sales",
      "No substitutes"
    ]);
    expect(
      shopAgentLimits(
        policy({ negotiationAllowed: false, creditSalesAllowed: true, maximumCreditDays: 1 })
      ).slice(0, 2)
    ).toEqual(["Quotes catalogue prices only", "Offers credit up to 1 day"]);
  });

  it("keeps only grants in force, soonest to end first", () => {
    expect(activeStandingGrants(policy(), now).map((grant) => grant.id)).toEqual(["soon", "late"]);
    expect(activeStandingGrants(policy(), now)[0]!.label).toBe("Add customers");
  });

  it("lists agents that can reach this shop now, and no other", () => {
    const tokens = [
      token({ id: "this-shop" }),
      token({ id: "every-shop", shopId: null }),
      token({ id: "other-shop", shopId: "shop-2" }),
      token({ id: "revoked", revokedAt: at(-1) }),
      token({ id: "expired", expiresAt: at(-1) })
    ];
    expect(connectedAgentsForShop(tokens, "shop-1", now).map((item) => item.id)).toEqual([
      "this-shop",
      "every-shop"
    ]);
  });
});

describe("AgentsWorkingForYouPanel", () => {
  afterEach(() => {
    api.getJson.mockReset();
    api.deleteJson.mockReset();
    document.body.innerHTML = "";
  });

  async function render(tokens: McpAccessTokenSummary[]) {
    api.getJson.mockResolvedValue({ tokens });
    const onEditAgent = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AgentsWorkingForYouPanel
          businessId="shop-1"
          businessName="Kamau Hardware"
          agentName="Kamau Quotes"
          agentStatus="active"
          instructionPolicy={policy()}
          onEditAgent={onEditAgent}
          now={now}
        />
      )
    );
    const button = (label: string) =>
      [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;
    return { host, button, onEditAgent };
  }

  it("shows the shop agent, its grants, and each connected agent", async () => {
    const view = await render([token({}), token({ id: "other", shopId: "shop-2", name: "Nope" })]);
    expect(api.getJson).toHaveBeenCalledWith("/v1/mcp/tokens");
    const text = view.host.textContent ?? "";
    expect(text).toContain("Agents working for Kamau Hardware");
    expect(text).toContain("Kamau Quotes");
    expect(text).toContain("Negotiates up to 5% off");
    expect(text).toContain("Without asking: add customers, draft invoices.");
    expect(text).toContain("Payments, messages to people, deletions and supplier orders always");
    expect(text).toContain("Bei-Scout");
    expect(text).toContain("Can read and act · this shop only");
    expect(text).not.toContain("Nope");
    act(() => view.button("Change what it may do").click());
    expect(view.onEditAgent).toHaveBeenCalledOnce();
  });

  it("disconnects an agent only after a second, explicit tap", async () => {
    const view = await render([token({})]);
    api.deleteJson.mockResolvedValue(token({ revokedAt: now.toISOString() }));
    act(() => view.button("Disconnect").click());
    expect(api.deleteJson).not.toHaveBeenCalled();
    await act(async () => view.button("Yes, disconnect Bei-Scout").click());
    expect(api.deleteJson).toHaveBeenCalledWith("/v1/mcp/tokens/token-1");
    const text = view.host.textContent ?? "";
    expect(text).toContain("Bei-Scout can no longer reach Kamau Hardware.");
    expect(text).toContain("No outside agent can reach this shop.");
  });

  it("loads a connected agent's recorded activity on request", async () => {
    const view = await render([token({})]);
    api.getJson.mockResolvedValueOnce({
      activity: [
        {
          id: "activity-1",
          toolName: "grogoni.get_profile",
          outcome: "responded",
          occurredAt: at(-1)
        }
      ]
    });
    await act(async () => view.button("View activity").click());
    expect(api.getJson).toHaveBeenLastCalledWith("/v1/mcp/tokens/token-1/activity");
    expect(view.host.textContent).toContain("grogoni.get_profile · Responded");
    expect(view.host.textContent).toContain("tool inputs and results are not shown");
  });

  it("says when nothing is connected, and when it asks before every change", async () => {
    api.getJson.mockResolvedValue({ tokens: [] });
    const host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      createRoot(host).render(
        <AgentsWorkingForYouPanel
          businessId="shop-1"
          businessName="Kamau Hardware"
          agentName="Kamau Quotes"
          agentStatus="draft"
          instructionPolicy={policy({ standingDelegations: [] })}
          onEditAgent={() => undefined}
          now={now}
        />
      )
    );
    expect(host.textContent).toContain("Asks you before every record change.");
    expect(host.textContent).toContain("No outside agent can reach this shop.");
    expect(host.textContent).toContain("Draft");
  });
});
