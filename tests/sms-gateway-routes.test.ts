import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { readSmsGatewayConfig } from "../services/api/src/messaging/sms-gateway/config";
import { createInMemorySmsGatewayRepository } from "../services/api/src/messaging/sms-gateway/repository";
import { SmsGatewayService } from "../services/api/src/messaging/sms-gateway/service";
import {
  FakeAndroidSmsGateway,
  fakePrivateBaseUrl,
  fakePrivateServerUrl,
  fakeRegistrationToken
} from "./fixtures/fake-android-sms-gateway";

type App = ReturnType<typeof buildApi>;

function setup(overrides: Record<string, string> = {}) {
  const gateway = new FakeAndroidSmsGateway();
  const smsGateway = new SmsGatewayService({
    config: readSmsGatewayConfig({
      SMS_GATEWAY_ENABLED: "true",
      SMS_GATEWAY_PRIVATE_MODE_ENABLED: "true",
      SMS_BACKGROUND_DISPATCH_ENABLED: "true",
      SMS_GATEWAY_PRIVATE_BASE_URL: fakePrivateBaseUrl,
      SMS_GATEWAY_PRIVATE_SERVER_URL: fakePrivateServerUrl,
      SMS_GATEWAY_PRIVATE_TOKEN: fakeRegistrationToken,
      SMS_GATEWAY_PUBLIC_API_URL: "https://api.grogoni.test",
      SMS_GATEWAY_CREDENTIAL_KEY: "route-test-credential-key-0123456789-abcdef",
      ...overrides
    }),
    repository: createInMemorySmsGatewayRepository(),
    fetcher: gateway.fetch,
    resolveHost: async () => ["93.184.216.34"]
  });
  const store = createCp2Store();
  const app = buildApi({ cp2: { store, smsGateway } });
  return { app, gateway, smsGateway, store };
}

async function createOwner(app: App, phone: string, name: string, pin: string) {
  const signup = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ method: "phone", contact: phone, pin })
  });
  expect(signup.statusCode, signup.body).toBe(200);
  const raw = signup.headers["set-cookie"];
  const cookie = (Array.isArray(raw) ? raw : [raw ?? ""])
    .map((entry) => entry.split(";")[0])
    .join("; ");
  const business = await request(app, "POST", "/businesses", cookie, { name, language: "en" });
  expect(business.statusCode, business.body).toBe(200);
  return { cookie, businessId: business.json<{ business: { id: string } }>().business.id };
}

function request(
  app: App,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  cookie: string | null,
  payload?: unknown
) {
  return app.inject({
    method,
    url,
    headers: {
      ...(payload === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie === null ? {} : { cookie })
    },
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) })
  });
}

async function connect(
  ctx: ReturnType<typeof setup>,
  owner: { cookie: string; businessId: string }
) {
  const started = await request(ctx.app, "POST", "/v1/sms-gateway/connections", owner.cookie, {
    businessId: owner.businessId,
    mode: "private",
    disclosureAccepted: true
  });
  expect(started.statusCode, started.body).toBe(200);
  const body = started.json<{
    pairing: { pairingId: string; code: string };
    pairingToken: string;
  }>();
  ctx.gateway.pairDevice(ctx.gateway.onlyUser().login);
  const polled = await request(
    ctx.app,
    "POST",
    `/v1/sms-gateway/pairings/${body.pairing.pairingId}/poll`,
    owner.cookie,
    {
      businessId: owner.businessId,
      pairingToken: body.pairingToken
    }
  );
  expect(polled.statusCode, polled.body).toBe(200);
  expect(polled.json<{ completed: boolean }>().completed).toBe(true);
}

describe("SMS gateway companion routes", () => {
  it("is limited to the signed-in shop owner and never caches responses", async () => {
    const ctx = setup();
    const owner = await createOwner(ctx.app, "+254700100001", "Owner Shop", "4821");
    const other = await createOwner(ctx.app, "+254700100002", "Other Shop", "4822");

    const anonymous = await request(
      ctx.app,
      "GET",
      `/v1/sms-gateway/status?businessId=${owner.businessId}`,
      null
    );
    expect(anonymous.statusCode).toBe(401);
    const foreign = await request(
      ctx.app,
      "GET",
      `/v1/sms-gateway/status?businessId=${owner.businessId}`,
      other.cookie
    );
    expect([403, 404]).toContain(foreign.statusCode);

    const status = await request(
      ctx.app,
      "GET",
      `/v1/sms-gateway/status?businessId=${owner.businessId}`,
      owner.cookie
    );
    expect(status.statusCode, status.body).toBe(200);
    expect(status.headers["cache-control"]).toBe("no-store");
    expect(status.json()).toMatchObject({
      enabled: true,
      modes: ["private"],
      connection: null,
      upstream: { app: "v1.79.5", server: "v1.54.0" }
    });
    await ctx.app.close();
  });

  it("sends a shop SMS through the companion in the background and records delivery from a signed webhook", async () => {
    const ctx = setup();
    const owner = await createOwner(ctx.app, "+254700100003", "Companion Shop", "4823");
    await connect(ctx, owner);

    const customer = await request(
      ctx.app,
      "POST",
      `/businesses/${owner.businessId}/customers`,
      owner.cookie,
      {
        name: "Wanjiku",
        phone: "+254711223355",
        email: null,
        notes: null
      }
    );
    expect(customer.statusCode, customer.body).toBe(200);
    const payload = {
      customerId: customer.json<{ id: string }>().id,
      provider: "native_sms",
      text: "Your order is ready for pickup.",
      idempotencyKey: "companion-order-ready-1"
    };
    const queued = await request(
      ctx.app,
      "POST",
      `/businesses/${owner.businessId}/channel-messages`,
      owner.cookie,
      payload
    );
    expect(queued.statusCode, queued.body).toBe(200);
    const message = queued.json<{ message: { id: string; status: string } }>().message;
    expect(message.status).toBe("queued");
    // A retried request is the same message, not a second SMS.
    const replay = await request(
      ctx.app,
      "POST",
      `/businesses/${owner.businessId}/channel-messages`,
      owner.cookie,
      payload
    );
    expect(replay.json<{ message: { id: string } }>().message.id).toBe(message.id);

    // The legacy device command queue is not used when the companion is connected.
    expect(ctx.store.snapshot().nativeSmsDeviceCommands ?? []).toHaveLength(0);

    await ctx.smsGateway.dispatchDue();
    const upstream = ctx.gateway.allMessages();
    expect(upstream).toHaveLength(1);
    expect(upstream[0]).toMatchObject({
      text: "Your order is ready for pickup.",
      phoneNumbers: ["+254711223355"]
    });

    const canonical = () =>
      ctx.store.snapshot().conversationMessages.find((entry) => entry.id === message.id);
    expect(canonical()).toMatchObject({
      smsDeliveryState: "accepted_by_gateway",
      status: "sending"
    });

    const login = ctx.gateway.onlyUser().login;
    for (const [event, field] of [
      ["sms:sent", "sentAt"],
      ["sms:delivered", "deliveredAt"]
    ] as const) {
      const hook = ctx.gateway.webhook(login, event, {
        messageId: upstream[0]!.id,
        [field]: new Date().toISOString()
      });
      const response = await ctx.app.inject({
        method: "POST",
        url: `/v1/sms-gateway/webhooks/${hook.token}`,
        headers: hook.headers,
        payload: hook.body
      });
      expect(response.statusCode, response.body).toBe(200);
    }
    expect(canonical()).toMatchObject({ smsDeliveryState: "delivered", status: "delivered" });
    expect(canonical()?.deliveredAt).toBeTruthy();
    await ctx.app.close();
  });

  it("rejects unsigned, oversized and unknown webhooks without a session", async () => {
    const ctx = setup();
    const owner = await createOwner(ctx.app, "+254700100004", "Hook Shop", "4824");
    await connect(ctx, owner);
    const login = ctx.gateway.onlyUser().login;
    const hook = ctx.gateway.webhook(login, "system:ping", {});

    const unsigned = await ctx.app.inject({
      method: "POST",
      url: `/v1/sms-gateway/webhooks/${hook.token}`,
      headers: { "content-type": "application/json" },
      payload: hook.body
    });
    expect(unsigned.statusCode).toBe(401);
    const unknown = await ctx.app.inject({
      method: "POST",
      url: `/v1/sms-gateway/webhooks/${"A".repeat(43)}`,
      headers: hook.headers,
      payload: hook.body
    });
    expect(unknown.statusCode).toBe(401);
    const huge = await ctx.app.inject({
      method: "POST",
      url: `/v1/sms-gateway/webhooks/${hook.token}`,
      headers: hook.headers,
      payload: " ".repeat(70_000)
    });
    expect(huge.statusCode).toBe(413);
    const ok = await ctx.app.inject({
      method: "POST",
      url: `/v1/sms-gateway/webhooks/${hook.token}`,
      headers: hook.headers,
      payload: hook.body
    });
    expect(ok.statusCode, ok.body).toBe(200);
    await ctx.app.close();
  });

  it("falls back to the existing Android device queue when no companion is connected", async () => {
    const ctx = setup({ SMS_GATEWAY_ENABLED: "false" });
    const owner = await createOwner(ctx.app, "+254700100005", "Plain Shop", "4825");
    const status = await request(
      ctx.app,
      "GET",
      `/v1/sms-gateway/status?businessId=${owner.businessId}`,
      owner.cookie
    );
    expect(status.json()).toMatchObject({ enabled: false, connection: null });
    const start = await request(ctx.app, "POST", "/v1/sms-gateway/connections", owner.cookie, {
      businessId: owner.businessId,
      mode: "private",
      disclosureAccepted: true
    });
    expect(start.statusCode).toBe(503);
    await ctx.app.close();
  });
});
