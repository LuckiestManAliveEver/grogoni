import { SmsTransportError } from "./types.js";

/**
 * Minimal client for the Android SMS Gateway HTTP API, written against server v1.54.0
 * (`/3rdparty/v1`, `/mobile/v1`). Credentials are passed per call and never logged.
 */
export interface UpstreamMessageState {
  id: string;
  deviceId: string | null;
  state: string;
  recipients: { phoneNumber: string; state: string; error: string | null }[];
}

export interface UpstreamDevice {
  id: string;
  name: string;
  lastSeen: string | null;
  state: string | null;
  simCards: {
    simNumber: number;
    carrierName: string | null;
    phoneNumber: string | null;
    iccid: string | null;
  }[];
}

export interface UpstreamWebhook {
  id: string;
  url: string;
  event: string;
  deviceId: string | null;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export class AndroidSmsGatewayClient {
  constructor(
    private readonly options: {
      baseUrl: string;
      login: string;
      password: string;
      fetcher?: typeof fetch;
      timeoutMs?: number;
    }
  ) {}

  private get authorization(): string {
    return `Basic ${Buffer.from(`${this.options.login}:${this.options.password}`).toString("base64")}`;
  }

  async health(): Promise<boolean> {
    try {
      await this.request("GET", "/health", undefined, { idempotent: true });
      return true;
    } catch (error) {
      if (error instanceof SmsTransportError && error.code === "SMS_GATEWAY_AUTH_FAILED")
        throw error;
      return false;
    }
  }

  async sendMessage(body: {
    id: string;
    textMessage: { text: string };
    phoneNumbers: string[];
    simNumber?: number;
    deviceId?: string;
    ttl: number;
    withDeliveryReport: boolean;
    priority: number;
  }): Promise<{ status: "created" | "duplicate"; state: UpstreamMessageState | null }> {
    try {
      const state = await this.request<UpstreamMessageState>("POST", "/messages", body, {
        idempotent: false,
        // E.164 is validated by Grogoni; upstream's validator defaults to the RU region.
        query: "?skipPhoneValidation=true"
      });
      return { status: "created", state: parseMessageState(state) };
    } catch (error) {
      if (error instanceof SmsTransportError && error.httpStatus === 409) {
        return { status: "duplicate", state: null };
      }
      throw error;
    }
  }

  async getMessage(id: string): Promise<UpstreamMessageState | null> {
    try {
      return parseMessageState(
        await this.request<unknown>("GET", `/messages/${encodeURIComponent(id)}`, undefined, {
          idempotent: true
        })
      );
    } catch (error) {
      if (error instanceof SmsTransportError && error.httpStatus === 404) return null;
      throw error;
    }
  }

  async cancelMessage(id: string): Promise<void> {
    await this.request("DELETE", `/messages/${encodeURIComponent(id)}`, undefined, {
      idempotent: true
    });
  }

  async listDevices(): Promise<UpstreamDevice[]> {
    const devices = await this.request<unknown>("GET", "/devices", undefined, { idempotent: true });
    if (!Array.isArray(devices)) return [];
    return devices.flatMap((entry) => {
      const device = entry as Record<string, unknown>;
      if (typeof device.id !== "string") return [];
      const sims = Array.isArray(device.simCards) ? device.simCards : [];
      return [
        {
          id: device.id,
          name: typeof device.name === "string" ? device.name.slice(0, 80) : "Android phone",
          lastSeen: typeof device.lastSeen === "string" ? device.lastSeen : null,
          state: typeof device.state === "string" ? device.state : null,
          simCards: sims.flatMap((raw) => {
            const sim = raw as Record<string, unknown>;
            return typeof sim.simNumber === "number" && sim.simNumber >= 1 && sim.simNumber <= 3
              ? [
                  {
                    simNumber: sim.simNumber,
                    carrierName: typeof sim.carrierName === "string" ? sim.carrierName : null,
                    phoneNumber: typeof sim.phoneNumber === "string" ? sim.phoneNumber : null,
                    iccid: typeof sim.iccid === "string" ? sim.iccid : null
                  }
                ]
              : [];
          })
        }
      ];
    });
  }

  async deleteDevice(id: string): Promise<void> {
    await this.request("DELETE", `/devices/${encodeURIComponent(id)}`, undefined, {
      idempotent: true
    });
  }

  async listWebhooks(): Promise<UpstreamWebhook[]> {
    const hooks = await this.request<unknown>("GET", "/webhooks", undefined, { idempotent: true });
    return Array.isArray(hooks)
      ? hooks.flatMap((raw) => {
          const hook = raw as Record<string, unknown>;
          return typeof hook.id === "string" && typeof hook.url === "string"
            ? [
                {
                  id: hook.id,
                  url: hook.url,
                  event: String(hook.event ?? ""),
                  deviceId: typeof hook.deviceId === "string" ? hook.deviceId : null
                }
              ]
            : [];
        })
      : [];
  }

  async registerWebhook(hook: { id: string; url: string; event: string }): Promise<void> {
    await this.request("POST", "/webhooks", hook, { idempotent: true });
  }

  async deleteWebhook(id: string): Promise<void> {
    await this.request("DELETE", `/webhooks/${encodeURIComponent(id)}`, undefined, {
      idempotent: true
    });
  }

  /** Private server only: the phone signs webhooks with this key. */
  async setWebhookSigningKey(signingKey: string): Promise<void> {
    await this.request(
      "PATCH",
      "/settings",
      { webhooks: { signing_key: signingKey, internet_required: true, retry_count: 5 } },
      { idempotent: true }
    );
  }

  /** `GET /mobile/v1/user/code`: a one-time code the phone uses to join this gateway user. */
  async issuePairingCode(mobileBaseUrl: string): Promise<{ code: string; validUntil: string }> {
    const response = await this.request<Record<string, unknown>>("GET", "/user/code", undefined, {
      idempotent: true,
      baseUrl: mobileBaseUrl
    });
    if (typeof response.code !== "string" || typeof response.validUntil !== "string") {
      throw new SmsTransportError("permanent", "SMS_GATEWAY_UNAVAILABLE", "Pairing code missing.");
    }
    return { code: response.code, validUntil: response.validUntil };
  }

  /**
   * `POST /mobile/v1/device` with the private server token creates a new gateway user. The
   * placeholder device it also creates is deleted right after (see provisioning in service.ts).
   */
  static async provisionUser(input: {
    mobileBaseUrl: string;
    registrationToken: string;
    fetcher?: typeof fetch;
  }): Promise<{ login: string; password: string; deviceId: string }> {
    const fetcher = input.fetcher ?? fetch;
    let response: Response;
    try {
      response = await fetcher(`${input.mobileBaseUrl.replace(/\/+$/u, "")}/device`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.registrationToken}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ name: "grogoni-provisioning" }),
        signal: AbortSignal.timeout(10_000),
        redirect: "error"
      });
    } catch {
      throw new SmsTransportError("retryable", "SMS_GATEWAY_UNAVAILABLE", "Gateway unreachable.");
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || body === null) {
      throw translateStatus(response.status, false);
    }
    if (
      typeof body.login !== "string" ||
      typeof body.password !== "string" ||
      typeof body.id !== "string"
    ) {
      throw new SmsTransportError("permanent", "SMS_GATEWAY_UNAVAILABLE", "Unexpected response.");
    }
    return { login: body.login, password: body.password, deviceId: body.id };
  }

  private async request<T>(
    method: Method,
    path: string,
    body: unknown,
    options: { idempotent: boolean; query?: string; baseUrl?: string }
  ): Promise<T> {
    const base = (options.baseUrl ?? this.options.baseUrl).replace(/\/+$/u, "");
    let response: Response;
    try {
      response = await (this.options.fetcher ?? fetch)(`${base}${path}${options.query ?? ""}`, {
        method,
        headers: {
          authorization: this.authorization,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
        // A redirect could forward Basic credentials to another host.
        redirect: "error"
      });
    } catch {
      throw new SmsTransportError(
        options.idempotent ? "retryable" : "uncertain",
        options.idempotent ? "SMS_GATEWAY_UNAVAILABLE" : "SMS_DELIVERY_UNKNOWN",
        "The SMS gateway did not answer."
      );
    }
    if (!response.ok) throw translateStatus(response.status, !options.idempotent);
    if (response.status === 204) return undefined as T;
    const text = await response.text().catch(() => "");
    if (text === "") return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      if (!options.idempotent) {
        throw new SmsTransportError(
          "uncertain",
          "SMS_DELIVERY_UNKNOWN",
          "Unreadable gateway response.",
          response.status
        );
      }
      throw new SmsTransportError(
        "retryable",
        "SMS_GATEWAY_UNAVAILABLE",
        "Unreadable gateway response.",
        response.status
      );
    }
  }
}

function translateStatus(status: number, sideEffecting: boolean): SmsTransportError {
  if (status === 401 || status === 403) {
    return new SmsTransportError(
      "permanent",
      "SMS_GATEWAY_AUTH_FAILED",
      "Gateway rejected the credentials.",
      status
    );
  }
  if (status === 409) {
    return new SmsTransportError("permanent", "SMS_SEND_FAILED", "Already exists.", status);
  }
  if (status === 400 || status === 422) {
    return new SmsTransportError(
      "permanent",
      "SMS_INVALID_RECIPIENT",
      "Gateway rejected the request.",
      status
    );
  }
  if (status === 404) {
    return new SmsTransportError("permanent", "SMS_SEND_FAILED", "Not found.", status);
  }
  if (status === 429) {
    return new SmsTransportError("retryable", "SMS_RATE_LIMITED", "Gateway rate limit.", status);
  }
  if (status >= 500 && sideEffecting) {
    // The server or a proxy failed after receiving the request: the message may exist.
    return new SmsTransportError(
      "uncertain",
      "SMS_DELIVERY_UNKNOWN",
      "Gateway error after the request was sent.",
      status
    );
  }
  return new SmsTransportError("retryable", "SMS_GATEWAY_UNAVAILABLE", "Gateway error.", status);
}

function parseMessageState(value: unknown): UpstreamMessageState | null {
  if (value === null || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.state !== "string") return null;
  return {
    id: raw.id,
    deviceId: typeof raw.deviceId === "string" ? raw.deviceId : null,
    state: raw.state,
    recipients: Array.isArray(raw.recipients)
      ? raw.recipients.flatMap((entry) => {
          const recipient = entry as Record<string, unknown>;
          return typeof recipient.state === "string"
            ? [
                {
                  phoneNumber: String(recipient.phoneNumber ?? ""),
                  state: recipient.state,
                  error: typeof recipient.error === "string" ? recipient.error : null
                }
              ]
            : [];
        })
      : []
  };
}
