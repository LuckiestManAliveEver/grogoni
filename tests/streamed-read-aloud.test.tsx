// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../apps/web/src/app-shell";
import type * as VoiceSpeech from "../apps/web/src/messaging/voice-speech";

const speak = vi.hoisted(() => vi.fn());
vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeech>()),
  speakReply: speak,
  createSpeechSession: (environment: VoiceSpeech.SpeechEnvironment) => ({
    speak: (text: string) => speak(environment, text),
    close: () => {}
  })
}));
const { useReadAloud } = await import("../apps/web/src/hooks/useReadAloud");

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("streamed Listen", () => {
  it("speaks preview sentences and only the unspoken final remainder", async () => {
    const pending: Array<(value: "finished") => void> = [];
    speak.mockReset().mockImplementation(() => ({
      done: new Promise((resolve) => pending.push(resolve)),
      stop: vi.fn()
    }));
    const preview: ChatMessage = { id: "agent-preview-test", author: "grogoniclaw", body: "First" };
    let control!: ReturnType<typeof useReadAloud>;
    function Harness({ messages }: { messages: ChatMessage[] }) {
      control = useReadAloud(undefined, messages, "conversation", true);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Harness messages={[preview]} />));
    await act(async () => control.toggle(preview.id, preview.body));
    expect(speak).not.toHaveBeenCalled();
    await act(async () =>
      root.render(<Harness messages={[{ ...preview, body: "First sentence. Next" }]} />)
    );
    expect(speak.mock.calls.map((call) => call[1])).toEqual(["First sentence."]);
    await act(async () =>
      root.render(
        <Harness
          messages={[
            { id: "final", author: "grogoniclaw", body: "First sentence. Next sentence." }
          ]}
        />
      )
    );
    expect(control.speakingId).toBe("final");
    await act(async () => pending.shift()!("finished"));
    expect(speak.mock.calls.map((call) => call[1])).toEqual(["First sentence.", "Next sentence."]);
    await act(async () => pending.shift()!("finished"));
    await act(async () => root.unmount());
  });

  it("stops a preview when the user changes conversations", async () => {
    const stop = vi.fn();
    speak.mockReset().mockReturnValue({ done: new Promise(() => {}), stop });
    const preview: ChatMessage = {
      id: "agent-preview-test",
      author: "grogoniclaw",
      body: "A sentence. More"
    };
    let control!: ReturnType<typeof useReadAloud>;
    function Harness({ conversationId }: { conversationId: string }) {
      control = useReadAloud(undefined, [preview], conversationId, true);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Harness conversationId="first" />));
    await act(async () => control.toggle(preview.id, preview.body));
    await act(async () => root.render(<Harness conversationId="second" />));
    expect(stop).toHaveBeenCalledOnce();
    await act(async () => root.unmount());
  });
});
