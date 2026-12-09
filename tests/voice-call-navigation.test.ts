// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import {
  detectNavigation,
  navigationConfirmation,
  type VoiceDestination
} from "../apps/web/src/messaging/voice-navigation";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";

function harness(heard: string[], say: (text: string) => Promise<boolean> = async () => true) {
  const states: ConversationVoiceState[] = [];
  const notices: string[] = [];
  let activity!: (value: "speech" | "silence") => void;
  const recordings: Array<VoiceNoteRecording & { cancel: ReturnType<typeof vi.fn> }> = [];
  const send = vi.fn(() => true);
  const opened: VoiceDestination[] = [];
  const available = new Set<VoiceDestination>(["products", "customers", "chat"]);
  const spoken = vi.fn(say);
  const controller = new ConversationVoice({
    record: async () => {
      const recording = {
        startedAt: new Date(),
        cancel: vi.fn(),
        stop: vi.fn(async () => new File(["sound"], "voice.webm", { type: "audio/webm" }))
      };
      recordings.push(recording);
      return recording;
    },
    watch: (_recording, callback) => {
      activity = callback;
      return vi.fn();
    },
    transcribe: vi.fn(async () => heard.shift() ?? ""),
    send,
    release: vi.fn(),
    speech: { speak: vi.fn(), close: vi.fn(), say: spoken },
    changed: (state, notice) => {
      states.push(state);
      if (notice) notices.push(notice);
    },
    navigate: (text) => {
      const command = detectNavigation(text, available, ["Amani"]);
      if (command === null) return null;
      opened.push(command.destination);
      return navigationConfirmation(command);
    }
  });
  return {
    controller,
    states,
    notices,
    recordings,
    send,
    opened,
    spoken,
    speak: (value: "speech" | "silence") => activity(value)
  };
}

const flush = async () => {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
};
const turn = async (h: ReturnType<typeof harness>) => {
  h.speak("speech");
  h.speak("silence");
  await flush();
  await flush();
};

describe("navigating by voice during a call", () => {
  it("opens the screen, says so, sends nothing to the agent and listens again", async () => {
    const h = harness(["Amani, open my customers", "How much is sugar?"]);
    h.controller.start();
    await flush();
    await turn(h);
    expect(h.opened).toEqual(["customers"]);
    expect(h.send).not.toHaveBeenCalled();
    expect(h.spoken).toHaveBeenCalledWith("Opening customers.", false);
    expect(h.notices).toContain("Opening customers.");
    // The call is still on, with the microphone open for the next turn.
    expect(h.recordings).toHaveLength(2);
    expect(h.states.at(-1)).toBe("listening");
    // Anything that is not a navigation command is an ordinary turn for the agent.
    await turn(h);
    expect(h.send).toHaveBeenCalledWith("How much is sugar?");
    expect(h.opened).toEqual(["customers"]);
  });

  it("keeps the microphone closed until the confirmation has been said", async () => {
    let finish!: (value: boolean) => void;
    const h = harness(
      ["fungua bidhaa"],
      () => new Promise<boolean>((resolve) => (finish = resolve))
    );
    h.controller.start();
    await flush();
    await turn(h);
    expect(h.opened).toEqual(["products"]);
    expect(h.spoken).toHaveBeenCalledWith("Nafungua bidhaa.", false);
    expect(h.recordings).toHaveLength(1);
    finish(true);
    await flush();
    await flush();
    expect(h.recordings).toHaveLength(2);
  });

  it("sends a request for a screen this person does not have to the agent", async () => {
    const h = harness(["open my invoices"]);
    h.controller.start();
    await flush();
    await turn(h);
    expect(h.opened).toEqual([]);
    expect(h.send).toHaveBeenCalledWith("open my invoices");
  });
});
