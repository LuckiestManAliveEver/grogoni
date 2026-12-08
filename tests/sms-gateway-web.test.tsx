// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ChannelEndpointSummary,
  SmsGatewayConnectionState,
  SmsGatewayStatusSummary
} from "@grogoni/shared-types";
import { useChatComposerState } from "../apps/web/src/hooks/useChatComposerState";
import { smsMessageDeliveryLabel } from "../apps/web/src/message-delivery-label";
import {
  smsGatewayCardCopy,
  smsGatewayCardView,
  smsGatewayDisclosure
} from "../apps/web/src/messaging/sms-gateway-card-model";
import { chooseSmsRoute, smsDeliveryLabel } from "../apps/web/src/messaging/sms-transport";

/** The handoff is built once phone parsing has loaded (phone-tools-loader.ts): wait for it. */
async function waitForSmsHandoff(read: () => unknown) {
  for (let tries = 0; tries < 150 && read() === null; tries += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const smsEndpoint = (status: ChannelEndpointSummary["status"]) =>
  ({
    channelId: "native_sms",
    provider: "native_sms",
    status,
    configured: true,
    authorized: true,
    capabilities: ["CAN_INITIATE", "CAN_REPLY"]
  }) as ChannelEndpointSummary;

describe("SMS routing policy", () => {
  it("sends inside Grogoni when the shop's SMS phone can take it, even if the phone is offline", () => {
    expect(
      chooseSmsRoute({ endpoints: [smsEndpoint("available")], online: true, hasRecipient: true })
    ).toBe("integrated");
    expect(
      chooseSmsRoute({ endpoints: [smsEndpoint("offline")], online: true, hasRecipient: true })
    ).toBe("integrated");
  });

  it("only offers the phone's SMS app when there is no integrated route", () => {
    expect(chooseSmsRoute({ endpoints: [], online: true, hasRecipient: true })).toBe(
      "manual_offer"
    );
    expect(
      chooseSmsRoute({
        endpoints: [smsEndpoint("setup_required")],
        online: true,
        hasRecipient: true
      })
    ).toBe("manual_offer");
    expect(
      chooseSmsRoute({ endpoints: [smsEndpoint("available")], online: false, hasRecipient: true })
    ).toBe("manual_offer");
    expect(
      chooseSmsRoute({
        endpoints: [],
        online: true,
        hasRecipient: true,
        manualFallbackEnabled: false
      })
    ).toBe("unavailable");
    expect(
      chooseSmsRoute({ endpoints: [smsEndpoint("available")], online: true, hasRecipient: false })
    ).toBe("unavailable");
  });

  it("labels SMS honestly: no read receipts, delivered only from a carrier report", () => {
    expect(smsDeliveryLabel("accepted_by_gateway")).toBe("Phone has it");
    expect(smsDeliveryLabel("sent")).toBe("Sent by phone");
    expect(smsDeliveryLabel("delivery_uncertain")).toBe("May not have sent");
    expect(smsMessageDeliveryLabel("delivery_uncertain").failed).toBe(true);
    expect(smsMessageDeliveryLabel("delivered")).toEqual({ text: "Delivered", failed: false });
    const all = [
      "pending_local",
      "queued",
      "dispatching",
      "accepted_by_gateway",
      "sent",
      "delivered",
      "failed",
      "delivery_uncertain",
      "cancelled",
      "expired"
    ] as const;
    for (const state of all) expect(smsDeliveryLabel(state)).not.toMatch(/read/iu);
  });
});

describe("Native companions card model", () => {
  const status = (
    state: SmsGatewayConnectionState | null,
    extra: Partial<SmsGatewayStatusSummary> = {}
  ): SmsGatewayStatusSummary => ({
    enabled: true,
    modes: ["private"],
    upstream: { app: "v1.79.5", server: "v1.54.0", releaseUrl: "https://example.test" },
    connection:
      state === null
        ? null
        : {
            id: "c",
            provider: "android_sms_gateway",
            mode: "private",
            state,
            businessId: "b",
            createdAt: "2026-12-05T00:00:00Z",
            lastHeartbeatAt: null,
            devices: [],
            preferences: {
              outgoingEnabled: true,
              incomingEnabled: false,
              allowedSenders: [],
              retentionDays: 30
            },
            agentDispatchStopped: false,
            recoveryAction: null
          },
    ...extra
  });

  it("covers all ten connection states with a recovery action where one exists", () => {
    const states = Object.keys(smsGatewayCardCopy) as SmsGatewayConnectionState[];
    expect(states).toHaveLength(10);
    for (const state of states) {
      const view = smsGatewayCardView(status(state));
      expect(view.state).toBe(state);
      expect(view.title.length).toBeGreaterThan(0);
      if (state !== "connected") expect(view.action).not.toBeNull();
    }
    expect(smsGatewayCardView(status(null)).action?.kind).toBe("connect");
    expect(smsGatewayCardView(status("device_offline")).detail).toMatch(/wait/iu);
  });

  it("asks for a SIM choice instead of guessing and stays honest when the feature is off", () => {
    const multiSim = status("connected");
    multiSim.connection!.recoveryAction = "choose_sim";
    expect(smsGatewayCardView(multiSim).action?.kind).toBe("choose_sim");
    expect(smsGatewayCardView(status(null, { enabled: false })).state).toBe("unavailable");
    expect(smsGatewayCardView(null).state).toBe("unavailable");
  });

  it("never claims SMS is end-to-end encrypted", () => {
    const text = [
      ...smsGatewayDisclosure,
      ...Object.values(smsGatewayCardCopy).map((copy) => copy.detail)
    ].join(" ");
    expect(text).toMatch(/not end-to-end encrypted/iu);
    expect(text.replace(/not end-to-end encrypted/giu, "")).not.toMatch(/end-to-end/iu);
  });
});

describe("Send as SMS", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { endpoints: [smsEndpoint("available")], integrated: true },
    { endpoints: [] as ChannelEndpointSummary[], integrated: false }
  ])(
    "routes through Grogoni when an SMS phone is connected: %j",
    async ({ endpoints, integrated }) => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
      const send = vi.fn();
      let hook: ReturnType<typeof useChatComposerState>;
      function Harness() {
        hook = useChatComposerState({
          activeConversationId: "human-chat",
          channelEndpoints: endpoints,
          chatDraft: "Order ready",
          initialEmailSubject: "",
          nearbyScope: null,
          smsDefaultCountry: "KE",
          onDraftChange: vi.fn(),
          onPlatformHandoff: vi.fn(),
          onSend: send
        });
        return null;
      }
      const root = createRoot(document.createElement("div"));
      try {
        await act(async () => root.render(createElement(Harness)));
        await act(async () => hook!.sendAsSms("+254712345678", "Jane"));
        if (integrated) {
          expect(send).toHaveBeenCalledWith("Order ready", "native_sms");
          expect(hook!.smsHandoffRequest).toBeNull();
        } else {
          expect(send).not.toHaveBeenCalled();
          // The review sheet, not the SMS app: the person still confirms before anything opens.
          await waitForSmsHandoff(() => hook!.smsHandoffRequest);
          expect(hook!.smsHandoffRequest).toMatchObject({
            recipient: "+254712345678",
            body: "Order ready"
          });
        }
      } finally {
        await act(async () => root.unmount());
      }
    }
  );
});

describe("SMS segment hint", () => {
  it("shows the SMS count and explains special characters", async () => {
    const { smsSegmentHint } = await import("../apps/web/src/messaging/sms-transport");
    expect(smsSegmentHint("")).toBeNull();
    expect(smsSegmentHint("a".repeat(161))).toBe("2 SMS");
    expect(smsSegmentHint("Asante 🙏")).toMatch(/^1 SMS · special characters \(🙏\)/u);
  });
});
