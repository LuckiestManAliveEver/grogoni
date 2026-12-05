/**
 * In-process fake of the Android SMS Gateway server (v1.54.0 API surface Grogoni uses), served
 * through an injected `fetch`. It models what the real server does that matters to Grogoni:
 * per-user isolation, client-set message ids with 409 on duplicates, devices with SIM cards,
 * webhooks and the signing key. It is NOT a substitute for the physical-device tests in
 * docs/messaging/android-sms-gateway/testing.md.
 */
import { createHmac } from "node:crypto";

export interface FakeDevice {
  id: string;
  name: string;
  lastSeen: string;
  simCards: Array<{
    simNumber: number;
    carrierName?: string;
    phoneNumber?: string;
    iccid?: string;
  }>;
}

export interface FakeMessage {
  id: string;
  deviceId: string | null;
  state: string;
  text: string;
  phoneNumbers: string[];
  simNumber: number | null;
  recipients: Array<{ phoneNumber: string; state: string; error?: string }>;
}

interface FakeUser {
  login: string;
  password: string;
  devices: FakeDevice[];
  messages: Map<string, FakeMessage>;
  webhooks: Map<string, { id: string; url: string; event: string }>;
  signingKey: string | null;
}

type Fault =
  | { kind: "network" }
  | { kind: "status"; status: number }
  /** The request reaches the server and takes effect, then the response is lost. */
  | { kind: "lost_response" };

export const fakeGatewayHost = "sms.gateway.test";
export const fakePrivateBaseUrl = `https://${fakeGatewayHost}/api/3rdparty/v1`;
export const fakePrivateServerUrl = `https://${fakeGatewayHost}/api`;
export const fakeRegistrationToken = "fake-private-token-0123456789";

export class FakeAndroidSmsGateway {
  readonly users = new Map<string, FakeUser>();
  readonly requests: Array<{ method: string; path: string }> = [];
  private readonly faults: Array<{ match: RegExp; fault: Fault }> = [];
  private sequence = 0;

  /** The `fetch` to inject into SmsGatewayService. */
  readonly fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method ?? "GET").toUpperCase();
    this.requests.push({ method, path: url.pathname });
    const faultIndex = this.faults.findIndex((entry) =>
      entry.match.test(`${method} ${url.pathname}`)
    );
    const fault = faultIndex === -1 ? null : this.faults.splice(faultIndex, 1)[0]!.fault;
    if (fault?.kind === "network") throw new TypeError("fetch failed");
    if (fault?.kind === "status") return json(fault.status, { message: "fault" });
    if (url.host !== fakeGatewayHost) throw new TypeError("fetch failed");
    const response = this.route(method, url, init);
    if (fault?.kind === "lost_response") throw new TypeError("socket hang up");
    return response;
  }) as typeof fetch;

  /** Makes the next request matching `pattern` ("METHOD /path") fail as described. */
  failNext(pattern: RegExp, fault: Fault): void {
    this.faults.push({ match: pattern, fault });
  }

  clearFaults(): void {
    this.faults.length = 0;
  }

  /** The phone joins the user with the pairing code (what the app does after the code is typed). */
  pairDevice(login: string, device: Partial<FakeDevice> = {}): FakeDevice {
    const user = this.requireUser(login);
    const created: FakeDevice = {
      id: device.id ?? `dev-${++this.sequence}`,
      name: device.name ?? "Tecno Spark",
      lastSeen: device.lastSeen ?? new Date().toISOString(),
      simCards: device.simCards ?? [
        { simNumber: 1, carrierName: "Safaricom", iccid: "8925400000000000001" }
      ]
    };
    user.devices.push(created);
    return created;
  }

  onlyUser(): FakeUser {
    const users = [...this.users.values()];
    if (users.length !== 1) throw new Error(`expected one gateway user, found ${users.length}`);
    return users[0]!;
  }

  allMessages(): FakeMessage[] {
    return [...this.users.values()].flatMap((user) => [...user.messages.values()]);
  }

  /** Builds a webhook exactly as the phone sends it: signed over body + timestamp. */
  webhook(
    login: string,
    event: string,
    payload: Record<string, unknown>,
    options: { id?: string; deviceId?: string; timestamp?: number; key?: string } = {}
  ) {
    const user = this.requireUser(login);
    const hook =
      [...user.webhooks.values()].find((candidate) => candidate.event === event) ??
      [...user.webhooks.values()][0];
    if (hook === undefined) throw new Error("no webhook registered");
    const token = new URL(hook.url).pathname.split("/").pop()!;
    const body = JSON.stringify({
      id: options.id ?? `evt-${++this.sequence}`,
      webhookId: hook.id,
      event,
      deviceId: options.deviceId ?? user.devices[0]?.id ?? "unknown",
      payload
    });
    const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
    const key = options.key ?? user.signingKey;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-timestamp": timestamp
    };
    if (key !== null)
      headers["x-signature"] = createHmac("sha256", key)
        .update(body + timestamp)
        .digest("hex");
    return { token, body, headers, rawBody: Buffer.from(body) };
  }

  private route(method: string, url: URL, init?: RequestInit): Response {
    const path = url.pathname;
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const headers = new Headers(init?.headers);
    if (path === "/api/mobile/v1/device" && method === "POST") {
      if (headers.get("authorization") !== `Bearer ${fakeRegistrationToken}`) return json(401, {});
      const login = `user${++this.sequence}`;
      const user: FakeUser = {
        login,
        password: `pw-${login}-secret`,
        devices: [],
        messages: new Map(),
        webhooks: new Map(),
        signingKey: null
      };
      this.users.set(login, user);
      const placeholder = this.pairDevice(login, { name: "grogoni-provisioning", simCards: [] });
      return json(201, {
        id: placeholder.id,
        login,
        password: user.password,
        token: "device-token"
      });
    }
    const user = this.authenticate(headers.get("authorization"));
    if (user === null) return json(401, { message: "unauthorized" });
    if (path === "/api/mobile/v1/user/code" && method === "GET") {
      return json(200, {
        code: String(100000 + (this.sequence++ % 899999)),
        validUntil: new Date(Date.now() + 60_000).toISOString()
      });
    }
    const prefix = "/api/3rdparty/v1";
    if (!path.startsWith(prefix)) return json(404, {});
    const rest = path.slice(prefix.length);
    const [, collection, id] = rest.split("/");
    switch (`${method} ${collection}${id === undefined ? "" : "/:id"}`) {
      case "GET devices":
        return json(
          200,
          user.devices.map((device) => ({
            id: device.id,
            name: device.name,
            lastSeen: device.lastSeen,
            simCards: device.simCards
          }))
        );
      case "DELETE devices/:id":
        user.devices = user.devices.filter((device) => device.id !== decodeURIComponent(id!));
        return new Response(null, { status: 204 });
      case "POST messages": {
        const messageId = String(body.id);
        if (user.messages.has(messageId)) return json(409, { message: "duplicate" });
        const phoneNumbers = body.phoneNumbers as string[];
        const message: FakeMessage = {
          id: messageId,
          deviceId:
            typeof body.deviceId === "string" ? body.deviceId : (user.devices[0]?.id ?? null),
          state: "Pending",
          text: (body.textMessage as { text: string }).text,
          phoneNumbers,
          simNumber: typeof body.simNumber === "number" ? body.simNumber : null,
          recipients: phoneNumbers.map((phoneNumber) => ({ phoneNumber, state: "Pending" }))
        };
        user.messages.set(messageId, message);
        return json(202, {
          id: messageId,
          deviceId: message.deviceId,
          state: "Pending",
          recipients: message.recipients
        });
      }
      case "GET messages/:id": {
        const message = user.messages.get(decodeURIComponent(id!));
        return message === undefined
          ? json(404, {})
          : json(200, {
              id: message.id,
              deviceId: message.deviceId,
              state: message.state,
              recipients: message.recipients
            });
      }
      case "DELETE messages/:id": {
        const message = user.messages.get(decodeURIComponent(id!));
        if (message === undefined) return json(404, {});
        if (message.state !== "Pending") return json(409, {});
        message.state = "Cancelled";
        return new Response(null, { status: 204 });
      }
      case "GET webhooks":
        return json(200, [...user.webhooks.values()]);
      case "POST webhooks": {
        const hook = { id: String(body.id), url: String(body.url), event: String(body.event) };
        user.webhooks.set(hook.id, hook);
        return json(201, hook);
      }
      case "DELETE webhooks/:id":
        user.webhooks.delete(decodeURIComponent(id!));
        return new Response(null, { status: 204 });
      case "PATCH settings": {
        const key = (body.webhooks as { signing_key?: string } | undefined)?.signing_key;
        if (typeof key === "string") user.signingKey = key;
        return json(200, {});
      }
      default:
        return json(404, {});
    }
  }

  /** Marks a message as processed by the phone (what the device reports upstream). */
  setMessageState(messageId: string, state: string, error?: string): void {
    for (const user of this.users.values()) {
      const message = user.messages.get(messageId);
      if (message === undefined) continue;
      message.state = state;
      message.recipients = message.recipients.map((recipient) => ({
        ...recipient,
        state,
        ...(error === undefined ? {} : { error })
      }));
    }
  }

  private authenticate(header: string | null): FakeUser | null {
    if (header === null || !header.startsWith("Basic ")) return null;
    const [login, password] = Buffer.from(header.slice(6), "base64").toString("utf8").split(":");
    const user = this.users.get(login ?? "");
    return user !== undefined && user.password === password ? user : null;
  }

  private requireUser(login: string): FakeUser {
    const user = this.users.get(login);
    if (user === undefined) throw new Error(`unknown gateway user ${login}`);
    return user;
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}
