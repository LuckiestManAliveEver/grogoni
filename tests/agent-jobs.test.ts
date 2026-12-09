import { describe, expect, it } from "vitest";
import type { AgentJobSummary, AgentJobsView } from "../packages/shared-types/src";
import { agentJobStateForTurn } from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

// docs/agents/agent-jobs.md: the merchant's job list ("Kazi") and receipts with undo.

interface RuntimeTurnResponse {
  session: { id: string };
  turn: {
    id: string;
    status: string;
    plan: { toolName: string; confirmationToken: string | null };
  };
}

describe("agent job state", () => {
  it("treats only tools that change the shop as jobs", () => {
    expect(
      agentJobStateForTurn({
        status: "completed",
        toolName: "products.list",
        readOnly: true,
        executedAt: "2026-12-06T08:00:00.000Z"
      })
    ).toBeNull();
    expect(
      agentJobStateForTurn({
        status: "clarifying",
        toolName: "unknown.clarify",
        readOnly: false,
        executedAt: null
      })
    ).toBeNull();
    expect(
      agentJobStateForTurn({
        status: "needs_confirmation",
        toolName: "product.update",
        readOnly: false,
        executedAt: null
      })
    ).toBe("waiting");
    expect(
      agentJobStateForTurn({
        status: "completed",
        toolName: "product.stock_adjust",
        readOnly: false,
        executedAt: "2026-12-06T08:00:00.000Z"
      })
    ).toBe("done");
    expect(
      agentJobStateForTurn({
        status: "blocked",
        toolName: "product.update",
        readOnly: false,
        executedAt: null
      })
    ).toBe("blocked");
  });
});

describe("agent jobs API", () => {
  it("sends job invalidations only to the requester and shop owners or managers", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app);
    const manager = await createOwnerBusiness(app, {
      contact: "254700001001",
      businessName: "Manager shop"
    });
    const cashier = await createOwnerBusiness(app, {
      contact: "254700001002",
      businessName: "Cashier shop"
    });
    const snapshot = store.snapshot();
    const managerUser = snapshot.memberships.find(
      (item) => item.businessId === manager.businessId
    )!.userId;
    const cashierUser = snapshot.memberships.find(
      (item) => item.businessId === cashier.businessId
    )!.userId;
    const managerAccount = snapshot.users.find((item) => item.id === managerUser)!.accountId;
    const cashierAccount = snapshot.users.find((item) => item.id === cashierUser)!.accountId;
    snapshot.memberships.push(
      { id: "manager-member", businessId: owner.businessId, userId: managerUser, role: "manager" },
      { id: "cashier-member", businessId: owner.businessId, userId: cashierUser, role: "cashier" }
    );
    store.hydrateSnapshot(snapshot);
    await turn(app, owner.businessId, owner.sessionCookie, { message: "add product sugar" });
    const hints = store
      .snapshot()
      .syncChanges.filter((change) => change.collection === "runtime_jobs");
    expect(hints.some((change) => change.accountId === managerAccount)).toBe(true);
    expect(hints.some((change) => change.accountId === cashierAccount)).toBe(false);
    expect(
      hints.every(
        (change) =>
          JSON.stringify(change.entity) === JSON.stringify({ businessId: owner.businessId })
      )
    ).toBe(true);
    await app.close();
  });

  it("records a stock change as a receipt and undoes it", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const { businessId, sessionCookie } = await createOwnerBusiness(app);

    const created = await turn(app, businessId, sessionCookie, { message: "add product sugar" });
    const adjusted = await turn(app, businessId, sessionCookie, {
      runtimeSessionId: created.session.id,
      message: "adjust stock sugar 40"
    });
    expect(adjusted.turn.plan.toolName).toBe("product.stock_adjust");
    const hints = store
      .snapshot()
      .syncChanges.filter((change) => change.collection === "runtime_jobs");
    expect(hints).toHaveLength(2);
    expect(
      hints.every(
        (change) =>
          change.shopId === businessId &&
          JSON.stringify(change.entity) === JSON.stringify({ businessId })
      )
    ).toBe(true);

    const { jobs } = await getJson<AgentJobsView>(
      app,
      `/businesses/${businessId}/runtime/jobs`,
      sessionCookie
    );
    // Newest first; product.create and product.stock_adjust are both jobs.
    expect(jobs.map((job) => job.toolName)).toEqual(["product.stock_adjust", "product.create"]);
    const team = await getJson<{ team: { done: number; blocked: number } }>(
      app,
      `/businesses/${businessId}/runtime/jobs?scope=team`,
      sessionCookie
    );
    expect(team.team).toMatchObject({ done: 2, blocked: 0 });
    const stockJob = jobs[0]!;
    expect(stockJob).toMatchObject({
      state: "done",
      label: expect.objectContaining({ en: expect.any(String), sw: expect.any(String) }),
      receipt: {
        changes: [{ entity: "product", label: "Sugar", field: "quantity", before: 0, after: 40 }],
        undo: { kind: "product.stock_revert", quantityBefore: 0, quantityAfter: 40 },
        undoneAt: null
      }
    });

    const undone = await postJson<{ job: AgentJobSummary }>(
      app,
      `/businesses/${businessId}/runtime/jobs/${stockJob.turnId}/undo`,
      {},
      sessionCookie
    );
    expect(undone.job.receipt?.undoneAt).toEqual(expect.any(String));
    expect(
      store.snapshot().syncChanges.filter((change) => change.collection === "runtime_jobs")
    ).toHaveLength(3);
    expect(store.snapshot().products[0]).toMatchObject({ name: "Sugar", quantity: 0 });

    // A second undo is refused, not repeated.
    const again = await app.inject({
      method: "POST",
      url: `/businesses/${businessId}/runtime/jobs/${stockJob.turnId}/undo`,
      headers: { "content-type": "application/json", cookie: sessionCookie },
      payload: "{}"
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: "agent_job_already_undone" });

    await app.close();
  });

  it("refuses an undo when the record changed after the helper's work", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const { businessId, sessionCookie } = await createOwnerBusiness(app);

    const created = await turn(app, businessId, sessionCookie, { message: "add product sugar" });
    await turn(app, businessId, sessionCookie, {
      runtimeSessionId: created.session.id,
      message: "adjust stock sugar 40"
    });
    await turn(app, businessId, sessionCookie, {
      runtimeSessionId: created.session.id,
      message: "adjust stock sugar 25"
    });

    const { jobs } = await getJson<AgentJobsView>(
      app,
      `/businesses/${businessId}/runtime/jobs`,
      sessionCookie
    );
    const firstAdjust = jobs.find(
      (job) => job.toolName === "product.stock_adjust" && job.receipt?.changes[0]?.after === 40
    );
    expect(firstAdjust).toBeDefined();
    const refused = await app.inject({
      method: "POST",
      url: `/businesses/${businessId}/runtime/jobs/${firstAdjust!.turnId}/undo`,
      headers: { "content-type": "application/json", cookie: sessionCookie },
      payload: "{}"
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "agent_job_changed_since" });
    expect(store.snapshot().products[0]?.quantity).toBe(25);

    await app.close();
  });

  it("lists a confirmation as waiting until it is answered, then reverts a confirmed edit", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const { businessId, sessionCookie } = await createOwnerBusiness(app);

    await turn(app, businessId, sessionCookie, { message: "add product sugar" });
    const proposed = await turn(app, businessId, sessionCookie, {
      message: "update product sugar ksh 200"
    });
    expect(proposed.turn.status).toBe("needs_confirmation");

    const waiting = await getJson<AgentJobsView>(
      app,
      `/businesses/${businessId}/runtime/jobs`,
      sessionCookie
    );
    expect(waiting.jobs[0]).toMatchObject({
      state: "waiting",
      toolName: "product.update",
      runtimeSessionId: proposed.session.id,
      confirmationToken: proposed.turn.plan.confirmationToken
    });

    await turn(app, businessId, sessionCookie, {
      runtimeSessionId: proposed.session.id,
      message: "confirm",
      confirmationToken: proposed.turn.plan.confirmationToken
    });

    const after = await getJson<AgentJobsView>(
      app,
      `/businesses/${businessId}/runtime/jobs`,
      sessionCookie
    );
    expect(after.jobs.some((job) => job.state === "waiting")).toBe(false);
    const edit = after.jobs.find(
      (job) => job.toolName === "product.update" && job.state === "done"
    );
    expect(edit?.receipt).toMatchObject({
      changes: [{ field: "sellingPrice", after: 200 }],
      undo: { kind: "product.revert" }
    });

    await postJson(
      app,
      `/businesses/${businessId}/runtime/jobs/${edit!.turnId}/undo`,
      {},
      sessionCookie
    );
    expect(store.snapshot().products[0]?.sellingPrice).not.toBe(200);

    await app.close();
  });

  it("drops a rejected confirmation from the waiting group", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const { businessId, sessionCookie } = await createOwnerBusiness(app);

    await turn(app, businessId, sessionCookie, { message: "add product sugar" });
    const proposed = await turn(app, businessId, sessionCookie, {
      message: "update product sugar ksh 200"
    });
    await postJson(
      app,
      `/businesses/${businessId}/runtime/approvals/reject`,
      {
        runtimeSessionId: proposed.session.id,
        confirmationToken: proposed.turn.plan.confirmationToken
      },
      sessionCookie
    );

    const { jobs } = await getJson<AgentJobsView>(
      app,
      `/businesses/${businessId}/runtime/jobs`,
      sessionCookie
    );
    expect(jobs.some((job) => job.state === "waiting")).toBe(false);

    await app.close();
  });

  it("keeps another owner's jobs and undo out of reach", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app);
    await turn(app, owner.businessId, owner.sessionCookie, { message: "add product sugar" });
    const { jobs } = await getJson<AgentJobsView>(
      app,
      `/businesses/${owner.businessId}/runtime/jobs`,
      owner.sessionCookie
    );

    const other = await createOwnerBusiness(app, {
      contact: "254700000123",
      businessName: "Other Shop"
    });
    const listed = await app.inject({
      method: "GET",
      url: `/businesses/${owner.businessId}/runtime/jobs`,
      headers: { cookie: other.sessionCookie }
    });
    expect(listed.statusCode).toBe(403);
    const undo = await app.inject({
      method: "POST",
      url: `/businesses/${other.businessId}/runtime/jobs/${jobs[0]!.turnId}/undo`,
      headers: { "content-type": "application/json", cookie: other.sessionCookie },
      payload: "{}"
    });
    expect(undo.statusCode).toBe(404);
    expect(store.snapshot().products).toHaveLength(1);

    await app.close();
  });
});

function turn(
  app: ReturnType<typeof buildApi>,
  businessId: string,
  cookie: string,
  body: Record<string, unknown>
) {
  return postJson<RuntimeTurnResponse>(
    app,
    `/businesses/${businessId}/runtime/turns`,
    body,
    cookie
  );
}

async function createOwnerBusiness(
  app: ReturnType<typeof buildApi>,
  options: { contact?: string; businessName?: string } = {}
) {
  const verifyResponse = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({
      method: "phone",
      contact: options.contact ?? "254700000009",
      pin: "3927"
    })
  });
  const setCookie = verifyResponse.headers["set-cookie"];
  const sessionCookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(";")[0] ?? "";
  expect(sessionCookie).not.toBe("");
  const business = await postJson<{ business: { id: string } }>(
    app,
    "/businesses",
    { name: options.businessName ?? "Jane's Shop", language: "en" },
    sessionCookie
  );
  return { businessId: business.business.id, sessionCookie };
}

async function postJson<TResponse>(
  app: ReturnType<typeof buildApi>,
  url: string,
  payload: Record<string, unknown>,
  cookie: string
): Promise<TResponse> {
  const response = await app.inject({
    method: "POST",
    url,
    headers: { "content-type": "application/json", cookie },
    payload: JSON.stringify(payload)
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TResponse>();
}

async function getJson<TResponse>(
  app: ReturnType<typeof buildApi>,
  url: string,
  cookie: string
): Promise<TResponse> {
  const response = await app.inject({ method: "GET", url, headers: { cookie } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TResponse>();
}
