// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiModelSummary } from "../packages/shared-types/src";

// The helper's contact card and Akili (mockup 6, docs/frontend/soko-mockup-review.md).

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
const stop = vi.fn();
const speakReply = vi.fn(() => ({ done: new Promise(() => {}), stop }));
vi.mock("../apps/web/src/messaging/voice-speech", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  speakReply: (...args: unknown[]) => speakReply(...(args as []))
}));
vi.mock("../apps/web/src/messaging/voice-rollout", () => ({ useVoiceCallsOffered: () => true }));

const { brainOptions, brainExecutionMode } = await import("../apps/web/src/helper-brain");
const { HelperBrainCard } = await import("../apps/web/src/HelperBrainCard");
const { HelperContactActions } = await import("../apps/web/src/HelperContactActions");
const { requestHelperCall, takeHelperCallRequest } =
  await import("../apps/web/src/messaging/call-request");
const { merchantCopy } = await import("../apps/web/src/merchant-copy");

function model(overrides: Partial<AiModelSummary>): AiModelSummary {
  return {
    id: "m",
    label: "Model",
    provider: "openrouter",
    description: "",
    capabilities: [],
    available: true,
    source: "hosted",
    format: "remote",
    license: null,
    licenseUrl: null,
    modelCardUrl: null,
    downloadUrl: null,
    fileName: null,
    fileSizeBytes: null,
    minimumMemoryGb: null,
    recommended: false,
    runtimeAvailability: { backend: "configured" },
    hostedExecutionTarget: "backend",
    costResponsibility: "platform-included",
    ...overrides
  } as AiModelSummary;
}

const catalogue = [
  model({ id: "small", label: "Small Local", hostedExecutionTarget: "local" }),
  model({
    id: "luna",
    label: "GPT-6 Luna",
    recommended: true,
    capabilities: ["reasoning", "vision", "multilingual"]
  }),
  model({ id: "big", label: "Big Paid", costResponsibility: "merchant" }),
  model({ id: "off", label: "Not set up", runtimeAvailability: { backend: "unconfigured" } })
];

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe("Akili: the helper's brain in plain words", () => {
  it("lists only runnable models, says what each is good at, who pays and where it runs", () => {
    const options = brainOptions(catalogue, merchantCopy("en").brain);
    expect(options.map((option) => option.id)).toEqual(["luna", "small", "big"]);
    expect(options[0]).toMatchObject({
      line: "Thinks things through · Reads photos and receipts · Kiswahili, English and more",
      cost: "Included with Grogoni",
      where: "Needs internet",
      merchantPays: false
    });
    expect(options[1]).toMatchObject({
      line: "Everyday replies",
      where: "Runs on your shop's computer"
    });
    expect(options[2]).toMatchObject({ cost: "You pay for this one", merchantPays: true });
    expect(brainExecutionMode("backend")).toBe("CLOUD_ONLY");
    expect(brainExecutionMode("local")).toBe("LOCAL_FIRST");
  });
});

describe("helper contact card", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    postJson.mockReset();
    speakReply.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("switches the brain through the checked activation, accepting the cost of a paid one", async () => {
    fetchFreshJson.mockImplementation(async (path: string) =>
      path === "/v1/ai-models"
        ? { models: catalogue }
        : { model: { id: "luna", name: "GPT-6 Luna" } }
    );
    postJson.mockResolvedValue({ binding: { modelId: "big" } });
    await act(async () => {
      root.render(<HelperBrainCard businessId="shop-1" agentId="shop-1" helperName="Msemaji" />);
      await flush();
    });
    const card = host.querySelector(".soko-brain")!;
    expect(card.textContent).toContain("Akili · which brain should Msemaji use?");
    const save = card.querySelector<HTMLButtonElement>(".row-actions button")!;
    expect(save.disabled).toBe(true);
    const big = card.querySelector<HTMLInputElement>('input[value="big"]')!;
    act(() => big.click());
    expect(card.textContent).toContain("Saving it means you accept that cost.");
    await act(async () => {
      save.click();
      await flush();
    });
    expect(postJson).toHaveBeenCalledWith("/api/agents/shop-1/models/big/activate", {
      shopId: "shop-1",
      executionTarget: "backend",
      executionMode: "CLOUD_ONLY",
      permissions: { allowRemoteShopDevice: false },
      costResponsibility: "merchant"
    });
    expect(card.textContent).toContain("Your helper now uses Big Paid.");
  });

  it("stays hidden from someone who may not manage the shop", async () => {
    fetchFreshJson.mockRejectedValue(new Error("Forbidden"));
    await act(async () => {
      root.render(<HelperBrainCard businessId="shop-1" agentId="shop-1" helperName="Msemaji" />);
      await flush();
    });
    expect(host.querySelector(".soko-brain")).toBeNull();
  });

  it("messages, calls and plays the helper's voice", async () => {
    const onMessage = vi.fn();
    const onCall = vi.fn();
    await act(async () => {
      root.render(
        <HelperContactActions sample="Sawa sawa!" onMessage={onMessage} onCall={onCall} />
      );
      await flush();
    });
    const [message, call, hear] = [...host.querySelectorAll("button")];
    act(() => message!.click());
    expect(onMessage).toHaveBeenCalledOnce();
    act(() => call!.click());
    expect(onCall).toHaveBeenCalledOnce();
    expect(takeHelperCallRequest()).toBe(true);
    act(() => hear!.click());
    expect(speakReply).toHaveBeenCalledWith(expect.anything(), "Sawa sawa!");
    expect(hear!.getAttribute("aria-pressed")).toBe("true");
    act(() => hear!.click());
    expect(stop).toHaveBeenCalledOnce();
  });

  it("forgets a call request after a few seconds, and takes it only once", () => {
    requestHelperCall(1_000);
    expect(takeHelperCallRequest(5_000)).toBe(true);
    expect(takeHelperCallRequest(5_001)).toBe(false);
    requestHelperCall(1_000);
    expect(takeHelperCallRequest(20_000)).toBe(false);
  });
});
