import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";

const origin = "https://app.example.test";
const headers = { cookie: "grogoni_session=session-1", origin };

function api(options: Parameters<typeof buildApi>[0] = {}) {
  const app = buildApi({
    webRoot: false,
    allowedCorsOrigins: [origin],
    perUserRateLimitMax: 3,
    perUserReadRateLimitMax: 10,
    ...options
  });
  app.get("/probe", async () => ({ ok: true }));
  app.post("/probe", async () => ({ ok: true }));
  app.log.level = "silent";
  return app;
}

describe("a signed-in session's request budget", () => {
  it("lets background reads not use up the budget a send needs", async () => {
    const app = api();
    try {
      for (let count = 0; count < 8; count++) {
        expect((await app.inject({ method: "GET", url: "/probe", headers })).statusCode).toBe(200);
      }
      expect((await app.inject({ method: "POST", url: "/probe", headers })).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("still limits writes and reads, each on their own", async () => {
    const app = api();
    try {
      for (let count = 0; count < 3; count++) {
        expect((await app.inject({ method: "POST", url: "/probe", headers })).statusCode).toBe(200);
      }
      expect((await app.inject({ method: "POST", url: "/probe", headers })).statusCode).toBe(429);
      expect((await app.inject({ method: "GET", url: "/probe", headers })).statusCode).toBe(200);

      for (let count = 0; count < 9; count++)
        await app.inject({ method: "GET", url: "/probe", headers });
      expect((await app.inject({ method: "GET", url: "/probe", headers })).statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });

  it("answers a refused request with CORS headers, so the page can read the 429", async () => {
    const app = api({ perUserRateLimitMax: 1 });
    try {
      await app.inject({ method: "POST", url: "/probe", headers });
      const limited = await app.inject({ method: "POST", url: "/probe", headers });
      expect(limited.statusCode).toBe(429);
      expect(limited.headers["access-control-allow-origin"]).toBe(origin);
      expect(limited.headers["access-control-allow-credentials"]).toBe("true");
      expect(limited.json()).toMatchObject({ code: "rate_limited" });
    } finally {
      await app.close();
    }
  });

  it("answers a saturated API with CORS headers too", async () => {
    const app = api({ maxConcurrentRequests: 1 });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    app.get("/held", async () => {
      await gate;
      return { ok: true };
    });
    try {
      const held = app.inject({ method: "GET", url: "/held", headers: { origin } });
      await new Promise((resolve) => setTimeout(resolve, 20));
      const busy = await app.inject({ method: "GET", url: "/probe", headers: { origin } });
      expect(busy.statusCode).toBe(503);
      expect(busy.headers["access-control-allow-origin"]).toBe(origin);
      release();
      await held;
    } finally {
      await app.close();
    }
  });
});
