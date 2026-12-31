import { describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { createAuthRoutes } from "../supabase/functions/api/auth-routes";
import {
  credentialHash,
  verifyCredential,
  hash,
  seal,
  unseal,
  tokenMatches,
  totpCode,
  verifyTotp
} from "../supabase/functions/api/credentials";
import type { SqlClient, Transaction } from "../supabase/functions/api/session-routes";
import { createHandler } from "../supabase/functions/api/handler";

const id = "00000000-0000-4000-8000-000000000001";
const secrets = {
  pin: "p".repeat(64),
  password: "w".repeat(64),
  audit: "a".repeat(64),
  encryption: "e".repeat(64)
};
const account = {
  account_id: id,
  user_id: id,
  status: "active",
  deleted_at: null,
  primary_auth_channel: "phone",
  primary_auth_destination: "+254712345678",
  identity_level: "strong",
  display_name: "Test user",
  language: "en"
};
const now = new Date().toISOString();
const session = {
  id,
  account_id: id,
  user_id: id,
  created_at: now,
  last_used_at: now,
  authenticated_at: now,
  pin_verified_at: now,
  expires_at: new Date(Date.now() + 900000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 86400000).toISOString(),
  inactivity_expires_at: new Date(Date.now() + 86400000).toISOString(),
  absolute_expires_at: new Date(Date.now() + 86400000 * 180).toISOString(),
  session_family_id: id,
  revoked_at: null,
  device_id: "test-device",
  device_name: "Test",
  browser_or_app: "web",
  platform: "test"
};
function request(path: string, data: unknown = {}, cookie = "", method = "POST") {
  return new Request(`https://example.com${path}`, {
    method,
    headers: { "content-type": "application/json", cookie },
    ...(method === "POST" ? { body: JSON.stringify(data) } : {})
  });
}
function setup(query: SqlClient["query"], passwordEnabled = true) {
  const transaction = vi.fn(async <T>(action: (client: SqlClient) => Promise<T>) =>
    action({ query })
  );
  const routes = createAuthRoutes({
    transaction: transaction as Transaction,
    secrets,
    passwordEnabled,
    normalizePhone: (value) => {
      if (value !== "+254712345678") throw new Error();
      return { e164: value, country: "KE", nationalNumber: "712345678" };
    }
  });
  return { routes, transaction };
}
function loginQuery(credential: string, attempts = 0, mfa = false) {
  return vi.fn(async (sql: string) => {
    if (sql.includes("from accounts a")) return { rows: [account] };
    if (sql.includes("select status, deleted_at")) return { rows: [account] };
    if (sql.includes("count(*)::int")) return { rows: [{ attempts }] };
    if (sql.includes("as credential")) return { rows: [{ credential }] };
    if (sql.includes("from mfa_factors")) return { rows: mfa ? [{ id }] : [] };
    if (sql.includes("insert into sessions")) return { rows: [session] };
    return { rows: [] };
  });
}

describe("Edge credential compatibility", () => {
  it("accepts an operator token only when one is configured and it matches", () => {
    const token = "t".repeat(32);
    expect(tokenMatches(token, token)).toBe(true);
    expect(tokenMatches("x".repeat(32), token)).toBe(false);
    expect(tokenMatches(null, token)).toBe(false);
    expect(tokenMatches("", undefined)).toBe(false);
    expect(tokenMatches("", "")).toBe(false);
    expect(tokenMatches("short", "short")).toBe(false);
  });
  it("requires a secure bootstrap key before creating a device account", async () => {
    const query = vi.fn<SqlClient["query"]>(async () => ({ rows: [] }));
    const { routes } = setup(query);
    const response = await routes(request("/auth/continue"), "/auth/continue");
    expect(response!.status).toBe(400);
    expect(await response!.json()).toMatchObject({ code: "auth_continue_idempotency_required" });
    expect(query.mock.calls.some(([sql]) => String(sql).includes("insert into accounts"))).toBe(
      false
    );
  });
  it("creates a device session without marking its PIN verified", async () => {
    const publicKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({
      format: "jwk"
    });
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("from accounts a"))
        return { rows: [{ ...account, primary_auth_channel: "device" }] };
      if (sql.includes("insert into sessions")) return { rows: [{ ...session }] };
      return { rows: [] };
    });
    const { routes } = setup(query);
    const req = request("/auth/continue", { devicePublicKeyJwk: publicKey });
    req.headers.set("idempotency-key", "x".repeat(40));
    const response = await routes(req, "/auth/continue");
    expect(response!.status).toBe(200);
    expect(await response!.json()).toMatchObject({
      account: { identityLevel: "device" },
      isNewAccount: true,
      deviceRecoveryCredentialId: expect.any(String)
    });
    expect(response!.headers.get("set-cookie")).toContain("grogoni_session=");
    expect(query).toHaveBeenCalledWith("update sessions set pin_verified_at = null where id = $1", [
      id
    ]);
  });
  it("enrolls and returns a recovery credential for an existing authenticated account", async () => {
    const publicKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({
      format: "jwk"
    });
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("select s.* from sessions")) return { rows: [{ ...session }] };
      if (sql.includes("from accounts a")) return { rows: [account] };
      return { rows: [] };
    });
    const { routes } = setup(query);
    const response = await routes(
      request("/auth/continue", { devicePublicKeyJwk: publicKey }, `grogoni_session=${id}`),
      "/auth/continue"
    );
    expect(response!.status).toBe(200);
    expect(await response!.json()).toMatchObject({
      deviceRecoveryCredentialId: expect.any(String),
      isNewAccount: false
    });
    expect(
      query.mock.calls.some(([sql]) => sql.includes("insert into cp2_device_recovery_credentials"))
    ).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
  });

  it("does not bind another account's recovery key to the current account", async () => {
    const publicKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({
      format: "jwk"
    });
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("select s.* from sessions")) return { rows: [{ ...session }] };
      if (sql.includes("from accounts a")) return { rows: [account] };
      if (sql.includes("select record from cp2_device_recovery_credentials"))
        return { rows: [{ record: { id, accountId: "other-account" } }] };
      return { rows: [] };
    });
    const { routes } = setup(query);
    const response = await routes(
      request("/auth/continue", { devicePublicKeyJwk: publicKey }, `grogoni_session=${id}`),
      "/auth/continue"
    );
    expect(response!.status).toBe(409);
    expect(await response!.json()).toMatchObject({ code: "device_credential_in_use" });
  });

  it.each([true, false])(
    "preserves scrypt formats and verifies secret and credential (PIN=%s)",
    (pin) => {
      const value = pin ? "3927" : "password-long-enough";
      const stored = credentialHash(id, value, secrets.pin, pin);
      expect(
        stored.startsWith(pin ? "scrypt$v2$16384$8$1$" : "scrypt$password-v1$32768$8$1$")
      ).toBe(true);
      expect(verifyCredential(id, value, stored, secrets.pin, pin)).toBe("current");
      expect(verifyCredential(id, "wrong", stored, secrets.pin, pin)).toBe("invalid");
      expect(verifyCredential(id, value, stored, secrets.password, pin)).toBe("invalid");
      expect(verifyCredential("other", value, stored, secrets.pin, pin)).toBe("invalid");
    }
  );
  it("accepts legacy PINs only after verification", () => {
    const stored = hash(`${id}:3927`);
    expect(verifyCredential(id, "3927", stored, secrets.pin, true)).toBe("legacy");
    expect(verifyCredential(id, "6180", stored, secrets.pin, true)).toBe("invalid");
  });
  it("rejects invalid hash parameters and malformed salts", () => {
    for (const stored of ["invalid", "scrypt$v2$999999$8$1$AA$AA", "scrypt$v2$16384$8$1$AA$AA"])
      expect(verifyCredential(id, "3927", stored, secrets.pin, true)).toBe("invalid");
  });
  it("encrypts refresh grace tokens with authenticated envelopes", () => {
    const envelope = seal("private-refresh-token", secrets.encryption);
    expect(envelope).not.toContain("private-refresh-token");
    expect(unseal(envelope, secrets.encryption)).toBe("private-refresh-token");
    expect(() => unseal(envelope, secrets.pin)).toThrow();
  });
});

describe("native Edge authentication routes", () => {
  it("does not enumerate mobile accounts during method discovery", async () => {
    const query = vi.fn();
    const { routes, transaction } = setup(query);
    for (const identifier of ["+254712345678", "+254712345678"]) {
      const r = await routes(
        request("/auth/login/methods", { type: "phone", identifier }),
        "/auth/login/methods"
      );
      expect(await r!.json()).toEqual({
        preferred: "pin",
        passkeyAvailable: false,
        passwordFallback: true,
        recoveryAvailable: true,
        smsLogin: false
      });
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it("rejects email and storefront entry points before any database lookup", async () => {
    const query = vi.fn();
    const { routes } = setup(query);
    for (const [path, payload] of [
      [
        "/auth/login/password",
        { type: "email", identifier: "backup@example.com", password: "password-long-enough" }
      ],
      ["/auth/pin/login", { method: "email", contact: "backup@example.com", pin: "7306" }],
      ["/auth/signup/start", { type: "email", identifier: "backup@example.com" }],
      ["/auth/pin/store-login", { grogoniId: "grogoni.store", pin: "7306" }]
    ] as const) {
      const response = await routes(request(path, payload), path);
      expect(response!.status).toBeGreaterThanOrEqual(400);
      expect(response!.headers.getSetCookie()).toHaveLength(0);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it("validates phone input and four-digit PINs before querying", async () => {
    const { routes, transaction } = setup(vi.fn());
    for (const data of [
      { method: "phone", contact: "bad", pin: "3927" },
      { method: "phone", contact: "+254712345678", pin: "12345" }
    ]) {
      expect((await routes(request("/auth/pin/login", data), "/auth/pin/login"))!.status).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([null, [], "invalid", { large: "x".repeat(9000) }])(
    "rejects invalid/oversized body %j",
    async (data) => {
      const { routes, transaction } = setup(vi.fn());
      const r = await routes(request("/auth/pin/login", data), "/auth/pin/login");
      expect([400, 413]).toContain(r!.status);
      expect(transaction).not.toHaveBeenCalled();
    }
  );
  it("rejects malformed JSON and wrong content type", async () => {
    const { routes } = setup(vi.fn());
    const malformed = new Request("https://example.com/auth/pin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{"
    });
    expect((await routes(malformed, "/auth/pin/login"))!.status).toBe(400);
    const wrong = new Request("https://example.com/auth/pin/login", { method: "POST", body: "{}" });
    expect((await routes(wrong, "/auth/pin/login"))!.status).toBe(415);
  });
  it.each([true, false])(
    "creates secure sessions after credential verification (PIN=%s)",
    async (pin) => {
      const value = pin ? "3927" : "password-long-enough";
      const path = pin ? "/auth/pin/login" : "/auth/login/password";
      const query = loginQuery(
        credentialHash(id, value, pin ? secrets.pin : secrets.password, pin)
      );
      const { routes } = setup(query);
      const r = await routes(
        request(
          path,
          pin
            ? { method: "phone", contact: "+254712345678", pin: value }
            : { type: "phone", identifier: "+254712345678", password: value }
        ),
        path
      );
      expect(r!.status).toBe(200);
      expect((await r!.json()).account.id).toBe(id);
      const cookies = r!.headers.getSetCookie();
      expect(cookies).toHaveLength(3);
      for (const cookie of cookies) {
        expect(cookie).toContain("HttpOnly; Secure; SameSite=None");
      }
      expect(query.mock.calls.some(([sql]) => sql.includes("insert into cp2_sessions"))).toBe(true);
    }
  );
  it("commits failed-attempt audit rows instead of throwing and rolling them back", async () => {
    const query = loginQuery(credentialHash(id, "3927", secrets.pin, true));
    const { routes, transaction } = setup(query);
    const r = await routes(
      request("/auth/pin/login", { method: "phone", contact: "+254712345678", pin: "6180" }),
      "/auth/pin/login"
    );
    expect(r!.status).toBe(401);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into auth_audit_events"))).toBe(
      true
    );
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
    expect(await transaction.mock.results[0].value).toBeInstanceOf(Response);
  });
  it("uses a durable lock and rejects login after five failures", async () => {
    const query = loginQuery("unused", 5);
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/pin/login", { method: "phone", contact: "+254712345678", pin: "3927" }),
      "/auth/pin/login"
    );
    expect(r!.status).toBe(429);
    expect(query.mock.calls.some(([sql]) => sql.includes("pg_advisory_xact_lock"))).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes("as credential"))).toBe(false);
  });
  it("does not bypass MFA on password login", async () => {
    const query = loginQuery(
      credentialHash(id, "password-long-enough", secrets.password, false),
      0,
      true
    );
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/login/password", {
        type: "phone",
        identifier: "+254712345678",
        password: "password-long-enough"
      }),
      "/auth/login/password"
    );
    expect(r!.status).toBe(202);
    const result = await r!.json();
    expect(result.mfaRequired).toBe(true);
    expect(result.factors).toEqual(["totp", "recovery_code"]);
    expect(result.transactionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(r!.headers.getSetCookie()).toHaveLength(0);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
  });
  it("honors password fallback configuration", async () => {
    const { routes, transaction } = setup(vi.fn(), false);
    const r = await routes(request("/auth/login/password", {}), "/auth/login/password");
    expect(r!.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });
  it("requires signup consent and matching passwords before accessing Neon", async () => {
    const { routes, transaction } = setup(vi.fn());
    const base = {
      transactionId: id,
      displayName: "Test",
      password: "password-long-enough",
      passwordConfirmation: "password-long-enough",
      termsAccepted: true,
      privacyAccepted: true
    };
    for (const data of [
      { ...base, termsAccepted: false },
      { ...base, passwordConfirmation: "different" }
    ]) {
      expect(
        (await routes(request("/auth/signup/complete", data), "/auth/signup/complete"))!.status
      ).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  it("does not query Neon for missing, malformed, or duplicate refresh cookies", async () => {
    const query = vi.fn();
    const { routes, transaction } = setup(query);
    for (const cookie of [
      "",
      "grogoni_refresh=bad",
      `grogoni_refresh=${"a".repeat(43)}; grogoni_refresh=${"a".repeat(43)}`
    ]) {
      const r = await routes(request("/auth/session/refresh", {}, cookie), "/auth/session/refresh");
      expect(r!.status).toBe(401);
      expect(r!.headers.getSetCookie()).toHaveLength(2);
    }
    expect(query).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it("rejects browser origins before executing authentication", async () => {
    const { routes, transaction } = setup(vi.fn());
    const handler = createHandler({
      applicationRoutes: routes,
      allowedOrigins: ["https://grogoni.com"],
      checkDatabase: vi.fn()
    });
    const r = await handler(
      new Request("https://example.com/api/auth/pin/login", {
        method: "POST",
        headers: { origin: "https://attacker.example", "content-type": "application/json" },
        body: "{}"
      })
    );
    expect(r.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });
  it("leaves unrelated routes and methods untouched", async () => {
    const { routes } = setup(vi.fn());
    expect(await routes(request("/businesses"), "/businesses")).toBeNull();
    expect(await routes(request("/auth/pin/login", {}, "", "GET"), "/auth/pin/login")).toBeNull();
  });
  it("rejects consumed signup transactions without creating credentials", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const { routes } = setup(query);
    const response = await routes(
      request("/auth/signup/complete", {
        transactionId: id,
        displayName: "Test",
        password: "password-long-enough",
        passwordConfirmation: "password-long-enough",
        termsAccepted: true,
        privacyAccepted: true
      }),
      "/auth/signup/complete"
    );
    expect(response!.status).toBe(400);
    expect(query.mock.calls).toHaveLength(1);
  });
  it.each(["/auth/bootstrap", "/auth/credentials/status", "/auth/pin/status"])(
    "protects %s",
    async (path) => {
      const query = vi.fn();
      const { routes } = setup(query);
      expect((await routes(request(path, {}, "", "GET"), path))!.status).toBe(401);
      expect(query).not.toHaveBeenCalled();
    }
  );
  describe("session step-up", () => {
    const cookie = `grogoni_session=${id}`;
    const stepUp = (attempts: number) => {
      const statements: Array<[string, unknown[]]> = [];
      const query = vi.fn(async (sql: string, values: unknown[] = []) => {
        statements.push([sql, values]);
        if (sql.includes("from sessions s join accounts"))
          return { rows: [{ ...session, pin_verified_at: null }] };
        if (sql.includes("count(*)::int as attempts")) return { rows: [{ attempts }] };
        if (sql.includes("password_credentials"))
          return {
            rows: [{ credential: credentialHash(id, "secure password", secrets.password, false) }]
          };
        if (sql.includes("account_pin_hashes"))
          return { rows: [{ credential: credentialHash(id, "3927", secrets.pin, true) }] };
        if (sql.includes("where a.id = $1")) return { rows: [account] };
        return { rows: [] };
      }) as unknown as SqlClient["query"];
      return { routes: setup(query).routes, statements };
    };

    it.each([
      ["/auth/password/verify", { password: "secure password" }],
      ["/auth/pin/verify", { pin: "3927" }]
    ])("%s records the proof in both session stores", async (path, body) => {
      const { routes, statements } = stepUp(0);
      const response = await routes(request(path, body, cookie), path);
      expect(response?.status).toBe(200);
      expect(
        statements.some(([sql]) => sql.startsWith("update sessions set pin_verified_at"))
      ).toBe(true);
      const mirrored = statements.find(([sql]) => sql.includes("update cp2_sessions"));
      expect(String(mirrored?.[1][1])).toContain("pinVerifiedAt");
    });

    it("audits a wrong answer so the limit survives across requests", async () => {
      const { routes, statements } = stepUp(0);
      const response = await routes(
        request("/auth/password/verify", { password: "wrong password" }, cookie),
        "/auth/password/verify"
      );
      expect(response?.status).toBe(401);
      expect(await response?.json()).toMatchObject({ code: "password_incorrect" });
      expect(statements.some(([, values]) => values.includes("auth.edge.login_failure"))).toBe(
        true
      );
      expect(statements.some(([sql]) => sql.startsWith("update sessions"))).toBe(false);
    });

    it("refuses even the right answer once the durable limit is reached", async () => {
      const { routes, statements } = stepUp(5);
      const response = await routes(
        request("/auth/pin/verify", { pin: "3927" }, cookie),
        "/auth/pin/verify"
      );
      expect(response?.status).toBe(429);
      expect(statements.some(([sql]) => sql.startsWith("update sessions"))).toBe(false);
    });

    it("rejects password step-up when password login is off", async () => {
      const { routes } = setup(vi.fn() as unknown as SqlClient["query"], false);
      const response = await routes(
        request("/auth/password/verify", { password: "secure password" }, cookie),
        "/auth/password/verify"
      );
      expect(response?.status).toBe(403);
    });

    it("needs a session", async () => {
      const { routes } = stepUp(0);
      const response = await routes(
        request("/auth/pin/verify", { pin: "3927" }),
        "/auth/pin/verify"
      );
      expect(response?.status).toBe(401);
    });
  });

  it("finds a guest's added phone by the current, unique user phone only", async () => {
    const statements: string[] = [];
    const query = loginQuery(credentialHash(id, "3927", secrets.pin, true));
    const spy = vi.fn(async (sql: string) => {
      statements.push(sql);
      return query(sql);
    }) as unknown as SqlClient["query"];
    await setup(spy).routes(
      request("/auth/pin/login", { method: "phone", contact: "+254712345678", pin: "3927" }),
      "/auth/pin/login"
    );
    const lookup = statements.find((sql) => sql.includes("from accounts a"));
    expect(lookup).toContain("u.phone_number_e164 = $2");
    expect(lookup).not.toContain("cp2_account_identities");
    expect(lookup).toContain("order by (u.phone_number_e164 = $2) is true desc");
  });

  it("rejects weak, malformed, or mismatched signup PINs before accessing Neon", async () => {
    const { routes, transaction } = setup(vi.fn(), false);
    const base = {
      transactionId: id,
      displayName: "Test",
      credentialType: "pin",
      pin: "3927",
      pinConfirmation: "3927",
      termsAccepted: true,
      privacyAccepted: true
    };
    for (const data of [
      { ...base, pin: "1234", pinConfirmation: "1234" },
      { ...base, pin: "39a7", pinConfirmation: "39a7" },
      { ...base, pinConfirmation: "3928" }
    ]) {
      expect(
        (await routes(request("/auth/signup/complete", data), "/auth/signup/complete"))!.status
      ).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("creates the account with a PIN and no password when the PIN is chosen", async () => {
    const statements: string[] = [];
    const query = vi.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes("from auth_transactions"))
        return { rows: [{ id, metadata: { identifierValue: "+254712345678" } }] };
      if (sql.includes("where a.id = $1")) return { rows: [account] };
      if (sql.includes("insert into sessions")) return { rows: [session] };
      return { rows: [] };
    }) as unknown as SqlClient["query"];
    // Password fallback disabled: a PIN signup must not depend on it.
    const response = await setup(query, false).routes(
      request("/auth/signup/complete", {
        transactionId: id,
        displayName: "Jane",
        credentialType: "pin",
        pin: "3927",
        pinConfirmation: "3927",
        termsAccepted: true,
        privacyAccepted: true
      }),
      "/auth/signup/complete"
    );
    expect(response?.status).toBe(200);
    expect(statements.some((sql) => sql.includes("insert into account_pin_hashes"))).toBe(true);
    expect(statements.some((sql) => sql.includes("insert into password_credentials"))).toBe(false);
  });

  it("upgrades a guest in place at signup instead of creating an account", async () => {
    const statements: string[] = [];
    const guest = {
      ...account,
      primary_auth_channel: "device",
      primary_auth_destination: "device:abc",
      identity_level: "device"
    };
    const query = vi.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes("from auth_transactions"))
        return {
          rows: [{ id, metadata: { identifierValue: "+254712345678" } }]
        };
      if (sql.includes("from sessions s join accounts")) return { rows: [session] };
      if (sql.includes("where a.id = $1")) return { rows: [guest] };
      if (sql.includes("insert into sessions")) return { rows: [session] };
      return { rows: [] };
    }) as unknown as SqlClient["query"];
    const response = await setup(query).routes(
      request(
        "/auth/signup/complete",
        {
          transactionId: id,
          displayName: "Jane",
          password: "secure first password",
          passwordConfirmation: "secure first password",
          termsAccepted: true,
          privacyAccepted: true
        },
        `grogoni_session=${id}`
      ),
      "/auth/signup/complete"
    );
    expect(response?.status).toBe(200);
    expect(
      statements.some((sql) => sql.startsWith("update accounts set primary_auth_channel"))
    ).toBe(true);
    expect(statements.some((sql) => sql.startsWith("insert into accounts"))).toBe(false);
  });

  it("delegates PIN setup to the shared recovery-aware authentication store", async () => {
    const query = vi.fn();
    const { routes } = setup(query);
    // PIN setup delegates to the shared store so recovery grants cannot be bypassed on Edge.
    expect(await routes(request("/auth/pin/setup", { pin: "3927" }), "/auth/pin/setup")).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});

describe("native Edge MFA", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const challenge = {
    id,
    account_id: id,
    attempts: 0,
    expires_at: new Date(Date.now() + 600000).toISOString()
  };
  function mfaQuery(
    options: {
      validTransaction?: boolean;
      lastStep?: number;
      recovery?: boolean;
      suspended?: boolean;
      attempts?: number;
    } = {}
  ) {
    return vi.fn(async (sql: string) => {
      if (sql.includes("select * from auth_transactions"))
        return { rows: options.validTransaction === false ? [] : [challenge] };
      if (sql.includes("from accounts a"))
        return { rows: [{ ...account, status: options.suspended ? "suspended" : "active" }] };
      if (sql.includes("count(*)::int")) return { rows: [{ attempts: options.attempts ?? 0 }] };
      if (sql.includes("select * from mfa_factors"))
        return {
          rows: [
            {
              id,
              account_id: id,
              factor_type: "totp",
              secret_encrypted: seal(secret, secrets.encryption),
              verified_at: now,
              created_at: now,
              last_used_step: options.lastStep ?? null
            }
          ]
        };
      if (sql.includes("update recovery_codes"))
        return {
          rows: options.recovery
            ? [{ id, account_id: id, code_hash: "private", used_at: now, created_at: now }]
            : []
        };
      if (sql.includes("insert into sessions")) return { rows: [session] };
      return { rows: [] };
    });
  }
  it("matches the RFC 6238 SHA-1 test vector and prevents time-step replay", () => {
    expect(totpCode(secret, 1)).toBe("287082");
    expect(verifyTotp(secret, "287082", 59000, null)).toBe(1);
    expect(verifyTotp(secret, "287082", 59000, 1)).toBeNull();
    expect(verifyTotp(secret, "bad", 59000, null)).toBeNull();
  });
  it("requires an active, unconsumed purpose-bound transaction for challenge discovery", async () => {
    const query = mfaQuery();
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/mfa/challenge", { transactionId: id }),
      "/auth/mfa/challenge"
    );
    expect(r!.status).toBe(200);
    expect(await r!.json()).toEqual({
      transactionId: id,
      factors: ["totp", "recovery_code"],
      expiresAt: challenge.expires_at
    });
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
    expect(query.mock.calls[0][0]).toContain("attempts < 5");
  });
  it("issues a session only after verified TOTP and mirrors the consumed step and transaction", async () => {
    const query = mfaQuery();
    const { routes } = setup(query);
    const code = totpCode(secret, Math.floor(Date.now() / 30000));
    const r = await routes(
      request("/auth/mfa/verify", { transactionId: id, factor: "totp", code }),
      "/auth/mfa/verify"
    );
    expect(r!.status).toBe(200);
    expect((await r!.json()).account.id).toBe(id);
    expect(r!.headers.getSetCookie()).toHaveLength(3);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into cp2_mfa_factors"))).toBe(
      true
    );
    expect(query.mock.calls.some(([sql]) => sql.includes("update cp2_auth_transactions"))).toBe(
      true
    );
  });
  it("persists failed verification without creating a session", async () => {
    const query = mfaQuery({ lastStep: Math.floor(Date.now() / 30000) + 1 });
    const { routes, transaction } = setup(query);
    const code = totpCode(secret, Math.floor(Date.now() / 30000));
    const r = await routes(
      request("/auth/mfa/verify", { transactionId: id, factor: "totp", code }),
      "/auth/mfa/verify"
    );
    expect(r!.status).toBe(401);
    expect((await r!.json()).code).toBe("mfa_code_invalid");
    expect(query.mock.calls.some(([sql]) => sql.includes("attempts = attempts + 1"))).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
    expect(await transaction.mock.results[0].value).toBeInstanceOf(Response);
  });
  it("atomically consumes single-use recovery codes", async () => {
    const query = mfaQuery({ recovery: true });
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/mfa/verify", {
        transactionId: id,
        factor: "recovery_code",
        code: "ABCD-EFGH"
      }),
      "/auth/mfa/verify"
    );
    expect(r!.status).toBe(200);
    expect(query.mock.calls.some(([sql]) => sql.includes("used_at is null returning *"))).toBe(
      true
    );
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into cp2_recovery_codes"))).toBe(
      true
    );
  });
  it.each([{ validTransaction: false }, { suspended: true }, { attempts: 5 }])(
    "rejects unusable transactions/accounts and durable lockout %j",
    async (options) => {
      const query = mfaQuery(options);
      const { routes } = setup(query);
      const r = await routes(
        request("/auth/mfa/verify", { transactionId: id, factor: "totp", code: "123456" }),
        "/auth/mfa/verify"
      );
      expect([400, 401, 429]).toContain(r!.status);
      expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
    }
  );
  it("rejects invalid factor types", async () => {
    const query = mfaQuery();
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/mfa/verify", { transactionId: id, factor: "sms", code: "123456" }),
      "/auth/mfa/verify"
    );
    expect(r!.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("durable refresh sessions", () => {
  const token = "r".repeat(43);
  function refreshQuery(old: Record<string, unknown>, replacement?: Record<string, unknown>) {
    return vi.fn(async (sql: string) => {
      if (sql.startsWith("select session_family_id")) return { rows: [{ session_family_id: id }] };
      if (sql.startsWith("select * from sessions")) return { rows: [old] };
      if (sql.includes("from accounts a")) return { rows: [account] };
      if (sql.includes("as encrypted_token")) return { rows: replacement ? [replacement] : [] };
      if (sql.includes("insert into sessions"))
        return { rows: [{ ...session, id: "00000000-0000-4000-8000-000000000002" }] };
      if (sql.includes("returning id, revoked_at")) return { rows: [{ id, revoked_at: now }] };
      return { rows: [] };
    });
  }
  it("rotates the access session and stores only an encrypted grace token", async () => {
    const query = refreshQuery(session);
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/session/refresh", {}, `grogoni_refresh=${token}`),
      "/auth/session/refresh"
    );
    expect(r!.status).toBe(200);
    const result = await r!.json();
    expect(result.authenticated).toBe(true);
    expect(result.deviceSession.current).toBe(true);
    expect(JSON.stringify(result)).not.toContain(token);
    expect(query.mock.calls.some(([sql]) => sql.includes("revocation_reason = 'rotated'"))).toBe(
      true
    );
    expect(query.mock.calls.some(([sql]) => sql.includes("record = record || $2::jsonb"))).toBe(
      true
    );
  });
  it("reuses the persisted replacement within the retry grace period", async () => {
    const query = refreshQuery(
      { ...session, revoked_at: now, revocation_reason: "rotated", rotated_at: now },
      {
        ...session,
        id: "00000000-0000-4000-8000-000000000002",
        encrypted_token: seal(token, secrets.encryption)
      }
    );
    const { routes } = setup(query);
    const r = await routes(
      request("/auth/session/refresh", {}, `grogoni_refresh=${token}`),
      "/auth/session/refresh"
    );
    expect(r!.status).toBe(200);
    expect(r!.headers.getSetCookie()[1]).toContain(token);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
  });
  it("revokes the family and commits the revocation on reuse after grace", async () => {
    const query = refreshQuery({
      ...session,
      revoked_at: now,
      revocation_reason: "rotated",
      rotated_at: new Date(Date.now() - 16000).toISOString()
    });
    const { routes, transaction } = setup(query);
    const r = await routes(
      request("/auth/session/refresh", {}, `grogoni_refresh=${token}`),
      "/auth/session/refresh"
    );
    expect(r!.status).toBe(401);
    expect((await r!.json()).code).toBe("auth_refresh_reuse_detected");
    expect(query.mock.calls.some(([sql]) => sql.includes("where session_family_id = $1"))).toBe(
      true
    );
    expect(query.mock.calls.some(([sql]) => sql.includes("update cp2_sessions"))).toBe(true);
    expect(await transaction.mock.results[0].value).toBeInstanceOf(Response);
  });
  it("revokes expired families and rejects logged-out credentials", async () => {
    for (const old of [
      { ...session, absolute_expires_at: new Date(Date.now() - 1000).toISOString() },
      { ...session, revoked_at: now, revocation_reason: "logout" }
    ]) {
      const query = refreshQuery(old);
      const { routes } = setup(query);
      const r = await routes(
        request("/auth/session/refresh", {}, `grogoni_refresh=${token}`),
        "/auth/session/refresh"
      );
      expect(r!.status).toBe(401);
      expect(query.mock.calls.some(([sql]) => sql.includes("insert into sessions"))).toBe(false);
    }
  });
});
