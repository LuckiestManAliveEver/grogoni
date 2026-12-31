/**
 * Login attempt limits of the Edge API on real PostgreSQL (supabase/functions/api/auth-routes.ts):
 * the daily cap, the all-accounts limit, the known-device allowance, and the durable limit around
 * domain routes that check a credential.
 */
import { randomInt } from "node:crypto";
import pg from "../services/api/node_modules/pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createAuthRoutes,
  readGlobalLoginFailureLimit
} from "../supabase/functions/api/auth-routes";
import type { SqlClient } from "../supabase/functions/api/session-routes";

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const pin = "3927";
const wrongPin = "8164";

it("reads the all-accounts limit, falling back to the default for anything invalid", () => {
  expect(readGlobalLoginFailureLimit(undefined)).toBe(500);
  expect(readGlobalLoginFailureLimit("lots")).toBe(500);
  expect(readGlobalLoginFailureLimit("-1")).toBe(500);
  expect(readGlobalLoginFailureLimit(" 40 ")).toBe(40);
  expect(readGlobalLoginFailureLimit("0")).toBe(0);
});

describe.skipIf(!databaseUrl)("Edge login limits on PostgreSQL", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
  });
  beforeEach(async () => {
    await pool.query("delete from auth_audit_events where event_type like 'auth.edge.%'");
  });
  afterAll(async () => {
    await pool.query("delete from auth_audit_events where event_type like 'auth.edge.%'");
    await pool.end();
  });

  const routes = (globalLoginFailureLimit = 0) =>
    createAuthRoutes({
      transaction: async (action) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const result = await action(client as unknown as SqlClient);
          await client.query("commit");
          return result;
        } catch (error) {
          await client.query("rollback");
          throw error;
        } finally {
          client.release();
        }
      },
      secrets: {
        pin: "p".repeat(64),
        password: "w".repeat(64),
        audit: "a".repeat(64),
        encryption: "e".repeat(64)
      },
      globalLoginFailureLimit,
      normalizePhone: (value) => ({ e164: value, country: "KE", nationalNumber: value.slice(4) })
    });
  type Routes = ReturnType<typeof routes>;
  const post = (path: string, data: unknown, cookie = "") =>
    new Request(`https://example.com${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(data)
    });
  const send = async (api: Routes, path: string, data: unknown, cookie = "") =>
    (await api(post(path, data, cookie), path))!;
  const cookies = (response: Response, name = "") =>
    response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0]!)
      .filter((value) => value.startsWith(name))
      .join("; ");
  const signUp = async (api: Routes) => {
    const contact = `+2547${String(randomInt(100_000_000)).padStart(8, "0")}`;
    const response = await send(api, "/auth/pin/signup", { method: "phone", contact, pin });
    expect(response.status).toBe(200);
    return { contact, response };
  };
  const login = async (api: Routes, contact: string, value: string, cookie = "") =>
    (await send(api, "/auth/pin/login", { method: "phone", contact, pin: value }, cookie)).status;
  const age = (interval: string) =>
    pool.query(
      "update auth_audit_events set created_at = created_at - $1::interval where event_type like 'auth.edge.%'",
      [interval]
    );

  it("keeps the owner's own device working while a stranger is locked out", async () => {
    const api = routes();
    const { contact, response } = await signUp(api);
    const known = cookies(response, "grogoni_known_device=");
    for (let index = 0; index < 5; index++) expect(await login(api, contact, wrongPin)).toBe(401);
    expect(await login(api, contact, pin)).toBe(429);
    expect(await login(api, contact, pin, known)).toBe(200);
    // Signing in on the known device does not reopen the account to the stranger.
    expect(await login(api, contact, pin)).toBe(429);
  });

  it("limits a known device too, and honours its cookie only for its own account", async () => {
    const api = routes();
    const owner = await signUp(api);
    const other = await signUp(api);
    const known = cookies(owner.response, "grogoni_known_device=");
    const foreign = cookies(other.response, "grogoni_known_device=");
    for (let index = 0; index < 5; index++)
      expect(await login(api, owner.contact, wrongPin, known)).toBe(401);
    expect(await login(api, owner.contact, pin, known)).toBe(429);

    for (let index = 0; index < 5; index++)
      expect(await login(api, owner.contact, wrongPin, foreign)).toBe(401);
    expect(await login(api, owner.contact, pin, foreign)).toBe(429);
    const extended = known.replace(/=\d+\./, `=${Date.now() + 10 ** 12}.`);
    expect(await login(api, owner.contact, pin, extended)).toBe(429);
  });

  it("caps failures at 20 a day, across 15-minute windows and successful logins", async () => {
    const api = routes();
    const { contact } = await signUp(api);
    for (let window = 0; window < 4; window++) {
      for (let index = 0; index < 5; index++) expect(await login(api, contact, wrongPin)).toBe(401);
      await age("16 minutes");
      if (window < 3) expect(await login(api, contact, pin)).toBe(200);
    }
    expect(await login(api, contact, pin)).toBe(429);
    await age("24 hours");
    expect(await login(api, contact, pin)).toBe(200);
  });

  it("holds back devices new to an account once failures across all accounts pile up", async () => {
    const api = routes(6);
    const accounts = [await signUp(api), await signUp(api), await signUp(api)];
    for (const { contact } of accounts)
      for (let index = 0; index < 2; index++) expect(await login(api, contact, wrongPin)).toBe(401);
    const untouched = await signUp(api);
    expect(await login(api, untouched.contact, pin)).toBe(429);
    const known = cookies(untouched.response, "grogoni_known_device=");
    expect(await login(api, untouched.contact, pin, known)).toBe(200);
    await age("16 minutes");
    expect(await login(api, untouched.contact, pin)).toBe(200);
  });

  it("limits domain credential checks durably, and counts only wrong answers", async () => {
    const api = routes();
    const { response } = await signUp(api);
    const session = cookies(response);
    const path = "/auth/pin/change";
    let handled = 0;
    const attempt = async (status: number, cookie = session) =>
      (await api.guardCredentialAttempt(post(path, {}, cookie), path, async () => {
        handled++;
        return new Response(null, { status });
      }))!.status;
    for (let index = 0; index < 8; index++)
      expect(await attempt(index % 2 ? 200 : 400)).not.toBe(429);
    handled = 0;
    // Parallel guesses are counted before they run, so they cannot slip past together.
    const results = await Promise.all(Array.from({ length: 9 }, () => attempt(401)));
    expect(results.filter((status) => status === 401)).toHaveLength(5);
    expect(results.filter((status) => status === 429)).toHaveLength(4);
    expect(handled).toBe(5);
    // Without a session the route itself answers; nothing is counted.
    expect(await attempt(401, "")).toBe(401);
  });

  it("shares one budget between joining an account by PIN and logging in to it", async () => {
    const api = routes();
    const target = await signUp(api);
    const guest = await signUp(api);
    const path = "/auth/identity/merge/pin";
    const merge = async () =>
      (await api.guardCredentialAttempt(
        post(
          path,
          { method: "phone", contact: target.contact, pin: wrongPin },
          cookies(guest.response)
        ),
        path,
        async () => new Response(null, { status: 401 })
      ))!.status;
    for (let index = 0; index < 5; index++) expect(await merge()).toBe(401);
    expect(await merge()).toBe(429);
    expect(await login(api, target.contact, pin)).toBe(429);
  });

  it("passes other routes straight through", async () => {
    const api = routes();
    const passed = await api.guardCredentialAttempt(
      post("/v1/messages", {}),
      "/v1/messages",
      async () => new Response(null, { status: 401 })
    );
    expect(passed!.status).toBe(401);
    const counted = await pool.query(
      "select 1 from auth_audit_events where event_type = 'auth.edge.login_failure'"
    );
    expect(counted.rows).toHaveLength(0);
  });
});
