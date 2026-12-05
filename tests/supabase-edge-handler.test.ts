import { describe, expect, it, vi } from "vitest";
import { createHandler } from "../supabase/functions/api/handler";

describe("Supabase Edge migration entry point", () => {
  it("serves liveness without loading the application router or connecting to the database", async () => {
    const applicationRoutes = vi.fn();
    const checkDatabase = vi.fn();
    const handler = createHandler({ applicationRoutes, checkDatabase, allowedOrigins: [] });
    expect((await handler(new Request("https://example.com/api/health"))).status).toBe(200);
    expect(applicationRoutes).not.toHaveBeenCalled();
    expect(checkDatabase).not.toHaveBeenCalled();
  });
  it("reports whole-function time after any stage timings the route added", async () => {
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: [],
      applicationRoutes: async () =>
        new Response("{}", { headers: { "Server-Timing": "load;dur=12.0, total;dur=20.0" } })
    });
    const routed = await handler(new Request("https://example.com/api/v1/conversations"));
    expect(routed.headers.get("server-timing")).toMatch(
      /^load;dur=12\.0, total;dur=20\.0, edge;dur=\d+\.\d$/u
    );
    const health = await handler(new Request("https://example.com/api/health"));
    expect(health.headers.get("server-timing")).toMatch(/^edge;dur=\d+\.\d$/u);
  });
  it("keeps a public route's own Cache-Control, and forces no-store everywhere else", async () => {
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: [],
      applicationRoutes: async (request) => {
        const headers = new Headers({ "cache-control": "public, max-age=60" });
        if (new URL(request.url).searchParams.has("cookie")) headers.set("set-cookie", "a=b");
        return new Response("{}", { headers });
      }
    });
    const header = async (path: string) =>
      (await handler(new Request(`https://example.com/api${path}`))).headers.get("cache-control");
    expect(await header("/public/marketplace-ads")).toBe("public, max-age=60");
    // A private route can never opt itself into caching, nor can an answer that sets a cookie.
    expect(await header("/v1/conversations")).toBe("no-store");
    expect(await header("/public/marketplace-ads?cookie=1")).toBe("no-store");
  });
  it("echoes the client's request id on every response, and replaces an unsafe one", async () => {
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: [],
      applicationRoutes: async () => new Response("{}")
    });
    const id = "0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11";
    const routed = await handler(
      new Request("https://example.com/api/v1/conversations", { headers: { "x-request-id": id } })
    );
    expect(routed.headers.get("x-request-id")).toBe(id);
    const health = await handler(
      new Request("https://example.com/api/health", { headers: { "x-request-id": id } })
    );
    expect(health.headers.get("x-request-id")).toBe(id);
    const unsafe = await handler(
      new Request("https://example.com/api/health", {
        headers: { "x-request-id": "<script>alert(1)</script>" }
      })
    );
    expect(unsafe.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/u);
  });
  it("logs route failures with a correlation ID without leaking exception messages", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const handler = createHandler({
        checkDatabase: vi.fn(),
        allowedOrigins: [],
        applicationRoutes: async () => {
          throw new Error("private credential data");
        }
      });
      const response = await handler(new Request("https://example.com/api/v1/shops?secret=value"));
      expect(response.status).toBe(503);
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(log).toHaveBeenCalledOnce();
      expect(log.mock.calls[0]?.[0]).toContain("edge_route_failed");
      expect(log.mock.calls[0]?.[0]).not.toContain("private credential data");
      expect(log.mock.calls[0]?.[0]).not.toContain("secret=value");
    } finally {
      log.mockRestore();
    }
  });
  it("preserves stream and download content types through the candidate gateway", async () => {
    const applicationRoutes = vi.fn(
      async () =>
        new Response("data: ready\n\n", {
          headers: { "content-type": "text/event-stream" }
        })
    );
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: [],
      applicationRoutes
    });
    const response = await handler(
      new Request("https://example.com/functions/v1/api-candidate/v1/ai/turn-stream/test")
    );
    expect(applicationRoutes.mock.calls[0]?.[1]).toBe("/v1/ai/turn-stream/test");
    expect(response.headers.get("content-type")).toBe("text/event-stream");
  });
  it("permits the frontend's session and request headers in a browser preflight", async () => {
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: ["https://grogoni-frontend.vercel.app"]
    });
    const response = await handler(
      new Request("https://example.com/api/auth/logout", {
        method: "OPTIONS",
        headers: {
          origin: "https://grogoni-frontend.vercel.app",
          "access-control-request-method": "POST",
          "access-control-request-headers": "x-grogoni-device-id,x-request-id"
        }
      })
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")).toContain("x-grogoni-device-id");
    expect(response.headers.get("access-control-allow-headers")).toContain("x-request-id");
    expect(response.headers.get("access-control-allow-headers")).toContain("mcp-session-id");
    expect(response.headers.get("access-control-expose-headers")).toContain("mcp-session-id");
  });
  it("handles the path forwarded by the hosted gateway", async () => {
    const handler = createHandler({ checkDatabase: vi.fn(), allowedOrigins: [] });
    const response = await handler(new Request("https://example.com/api/health/live"));
    expect(response.status).toBe(200);
    expect((await response.json()).runtime).toBe("supabase-edge");
  });
  it("checks Neon without reporting an unfinished API as ready", async () => {
    const checkDatabase = vi.fn(async () => {});
    const handler = createHandler({ checkDatabase, allowedOrigins: [], databaseProvider: "neon" });
    const db = await handler(new Request("https://example.com/functions/v1/api/health/db"));
    expect(db.status).toBe(200);
    expect((await db.json()).database).toEqual({ provider: "neon", ok: true });
    const ready = await handler(new Request("https://example.com/functions/v1/api/health/ready"));
    expect(ready.status).toBe(503);
    expect((await ready.json()).code).toBe("api_migration_incomplete");
    expect(checkDatabase).toHaveBeenCalledTimes(2);
  });
  it("does not expose connection errors", async () => {
    const handler = createHandler({
      checkDatabase: async () => {
        throw new Error("private connection details");
      },
      allowedOrigins: []
    });
    const response = await handler(new Request("https://example.com/health/db"));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private");
  });
  it("allows configured origins and rejects other browser origins", async () => {
    const handler = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: ["http://localhost:5173"]
    });
    const allowed = await handler(
      new Request("https://example.com/health/live", {
        headers: { origin: "http://localhost:5173" }
      })
    );
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    const denied = await handler(
      new Request("https://example.com/health/live", {
        headers: { origin: "https://other.example" }
      })
    );
    expect(denied.status).toBe(403);
  });
});
