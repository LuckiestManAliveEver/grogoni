// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { SmsGatewayConnectionSummary, SmsGatewayStatusSummary } from "@grogoni/shared-types";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: Array<{ path: string; body?: unknown }> = [];
const connection = (state: SmsGatewayConnectionSummary["state"]): SmsGatewayConnectionSummary => ({
  id: "c1",
  provider: "android_sms_gateway",
  mode: "private",
  state,
  businessId: "biz",
  createdAt: "2026-12-05T00:00:00Z",
  lastHeartbeatAt: null,
  devices:
    state === "connected"
      ? [
          {
            id: "d1",
            name: "Tecno Spark",
            lastSeenAt: new Date().toISOString(),
            online: true,
            preferred: true,
            disabled: false,
            sims: [
              {
                simNumber: 1,
                carrierName: "Safaricom",
                phoneNumberHint: "5678",
                usage: "business",
                available: true
              }
            ]
          }
        ]
      : [],
  preferences: {
    outgoingEnabled: true,
    incomingEnabled: false,
    allowedSenders: [],
    retentionDays: 30
  },
  agentDispatchStopped: false,
  recoveryAction: null
});
const status: SmsGatewayStatusSummary = {
  enabled: true,
  modes: ["private"],
  upstream: {
    app: "v1.79.5",
    server: "v1.54.0",
    releaseUrl: "https://github.com/capcom6/android-sms-gateway/releases/tag/v1.79.5"
  },
  connection: null
};

vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: vi.fn(async (path: string) => {
    calls.push({ path });
    return status;
  }),
  postJson: vi.fn(async (path: string, body: unknown) => {
    calls.push({ path, body });
    if (path === "/v1/sms-gateway/connections") {
      return {
        connection: connection("pairing"),
        pairing: {
          pairingId: "p1",
          code: "482913",
          serverUrl: "https://sms.example.test/api",
          expiresAt: new Date(Date.now() + 60_000).toISOString()
        },
        pairingToken: "browser-only-token"
      };
    }
    if (path.endsWith("/poll")) return { completed: true, connection: connection("connected") };
    throw new Error(`unexpected ${path}`);
  }),
  patchJson: vi.fn(),
  putJson: vi.fn(),
  deleteJson: vi.fn()
}));

describe("Native companions card", () => {
  it("requires the disclosure, shows the pairing code, and completes when the phone joins", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { AndroidSmsGatewayCard } = await import("../apps/web/src/AndroidSmsGatewayCard");
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(createElement(AndroidSmsGatewayCard, { businessId: "biz" }))
      );
      expect(container.textContent).toContain("Send SMS from Grogoni");
      expect(container.textContent).toContain("not end-to-end encrypted");
      const connect = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Connect a phone"
      )!;
      expect(connect.disabled).toBe(true);
      await act(async () =>
        (container.querySelector("input[type=checkbox]") as HTMLInputElement).click()
      );
      expect(connect.disabled).toBe(false);
      await act(async () => connect.click());
      expect(calls.find((call) => call.path === "/v1/sms-gateway/connections")?.body).toMatchObject(
        { businessId: "biz", mode: "private", disclosureAccepted: true }
      );
      expect(container.textContent).toContain("482913");
      expect(container.textContent).toContain("https://sms.example.test/api");
      // The pairing token is never rendered or stored.
      expect(container.innerHTML).not.toContain("browser-only-token");
      expect(JSON.stringify(localStorage)).not.toContain("browser-only-token");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_100);
      });
      expect(calls.some((call) => call.path === "/v1/sms-gateway/pairings/p1/poll")).toBe(true);
      expect(container.textContent).toContain("SMS phone connected");
      expect(container.textContent).toContain("Tecno Spark");
      expect(container.textContent).toContain("…5678");
    } finally {
      await act(async () => root.unmount());
      vi.useRealTimers();
    }
  });
});
