// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../apps/web/src/app-shell";
import type * as VoiceNote from "../apps/web/src/messaging/voice-note";
import type * as VoiceActivity from "../apps/web/src/messaging/voice-activity";
import type * as VoiceSpeech from "../apps/web/src/messaging/voice-speech";

const fakes = vi.hoisted(() => ({
  record: vi.fn(),
  watch: vi.fn(),
  transcribe: vi.fn(),
  speak: vi.fn(),
  stop: vi.fn(),
  close: vi.fn()
}));
vi.mock("../apps/web/src/messaging/voice-note", async (original) => ({
  ...(await original<typeof VoiceNote>()),
  startConversationRecording: fakes.record
}));
vi.mock("../apps/web/src/messaging/voice-activity", async (original) => ({
  ...(await original<typeof VoiceActivity>()),
  watchVoiceActivity: fakes.watch
}));
vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeech>()),
  browserSpeechEnvironment: () => ({}),
  createSpeechSession: () => ({ speak: fakes.speak, close: fakes.close }),
  transcribeRecording: fakes.transcribe
}));
const { useConversationVoice } = await import("../apps/web/src/hooks/useConversationVoice");
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("conversation voice hook", () => {
  it("sends speech, reads a streamed reply, and handles a spoken interruption", async () => {
    let activity!: (value: "speech" | "silence") => void;
    const recording = () => ({
      startedAt: new Date(),
      stream: {} as MediaStream,
      cancel: vi.fn(),
      stop: vi.fn(async () => new File(["audio"], "note.webm", { type: "audio/webm" }))
    });
    fakes.record.mockReset().mockImplementation(async () => recording());
    fakes.watch.mockReset().mockImplementation((_stream, callback) => {
      activity = callback;
      return vi.fn();
    });
    fakes.transcribe.mockReset().mockResolvedValue("One crate");
    fakes.speak.mockReset().mockReturnValue({ done: new Promise(() => {}), stop: fakes.stop });
    fakes.stop.mockReset();
    fakes.close.mockReset();
    const send = vi.fn();
    let voice!: ReturnType<typeof useConversationVoice>;
    function Harness({ messages, busy }: { messages: ChatMessage[]; busy: boolean }) {
      voice = useConversationVoice({
        conversationId: "one",
        available: true,
        busy,
        messages,
        send,
        stopOtherPlayback: () => {}
      });
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Harness messages={[]} busy={false} />));
    expect(voice.enabled).toBe(false);
    await act(async () => voice.toggle());
    expect(voice.state).toBe("listening");
    await act(async () => {
      activity("speech");
      activity("silence");
    });
    expect(send).toHaveBeenCalledWith("One crate");
    expect(voice.state).toBe("waiting");
    await act(async () =>
      root.render(
        <Harness
          busy
          messages={[
            { id: "agent-preview-live", author: "grogoniclaw", body: "First sentence. More" }
          ]}
        />
      )
    );
    expect(fakes.speak).toHaveBeenCalledWith("First sentence.");
    expect(voice.state).toBe("speaking");
    await act(async () => activity("speech"));
    expect(fakes.stop).toHaveBeenCalledOnce();
    expect(voice.state).toBe("listening");
    await act(async () => activity("silence"));
    expect(voice.state).toBe("queued");
    await act(async () => root.render(<Harness busy={false} messages={[]} />));
    expect(send).toHaveBeenCalledTimes(2);
    expect(voice.state).toBe("waiting");
    await act(async () => root.unmount());
    expect(fakes.close).toHaveBeenCalledOnce();
  });
});
