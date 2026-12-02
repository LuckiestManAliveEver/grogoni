// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import {
  addressesAgent,
  callFarewellText,
  detectCallEnd
} from "../apps/web/src/messaging/voice-call-commands";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";

const names = ["Amani", "Mama Wanjiru"];

describe("call-ending phrases (no model call)", () => {
  it.each([
    ["Goodbye", "en"],
    ["bye!", "en"],
    ["Bye bye.", "en"],
    ["End the call.", "en"],
    ["Please hang up now", "en"],
    ["OK thanks, bye", "en"],
    ["Disconnect.", "en"],
    ["That's all for now, thank you.", "en"],
    ["That is all for now", "en"],
    ["Amani, hang up please", "en"],
    ["Amany, end the call", "en"],
    ["Assistant, goodbye", "en"],
    ["Kwaheri", "sw"],
    ["Kwa heri!", "sw"],
    ["Sawa, kata simu", "sw"],
    ["Maliza simu tafadhali", "sw"],
    ["Asante sana, kwaheri", "sw"],
    ["Mama Wanjiru, kata simu sasa", "sw"],
    ["Poa, bai", "sw"]
  ])("ends on %j (%s)", (text, language) => {
    expect(detectCallEnd(text, names)).toMatchObject({ end: true, language });
  });

  it.each([
    "Say goodbye to the customer for me",
    "Don't hang up",
    "Do not end the call yet",
    'He said "bye" and left',
    "She said 'goodbye' to me",
    "Bye, but first add two crates of soda",
    "Kata bei ya sukari",
    "Send a goodbye message to Juma",
    "How do I end the call?",
    "Hang up the poster in the shop",
    "Amani, how much is sugar?",
    "",
    "bye ".repeat(20)
  ])("does not end on %j", (text) => {
    expect(detectCallEnd(text, names).end).toBe(false);
  });

  it("records whether the closing named the agent", () => {
    expect(detectCallEnd("Amani, bye", names).addressed).toBe(true);
    expect(detectCallEnd("bye", names).addressed).toBe(false);
  });

  it("recognizes the agent's name, with one mis-transcribed letter in longer names", () => {
    expect(addressesAgent("Amani, what is in stock?", names)).toBe(true);
    expect(addressesAgent("wanjeru please check the price", names)).toBe(true);
    expect(addressesAgent("what is in stock?", names)).toBe(false);
    // Short names must match exactly: "Ali" never matches "all".
    expect(addressesAgent("that is all", ["Ali"])).toBe(false);
  });
});

function harness(say: (text: string) => Promise<boolean>) {
  const states: ConversationVoiceState[] = [];
  let activity!: (value: "speech" | "silence") => void;
  const recordings: Array<VoiceNoteRecording & { cancel: ReturnType<typeof vi.fn> }> = [];
  const send = vi.fn(() => true);
  const release = vi.fn();
  const close = vi.fn();
  const endedByRequest = vi.fn();
  const transcribe = vi.fn(async () => "Amani, hang up please");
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
    transcribe,
    send,
    release,
    speech: { speak: vi.fn(), close, say: vi.fn(say) },
    changed: (state) => states.push(state),
    endsCall: (text) => {
      const decision = detectCallEnd(text, names);
      return decision.end ? decision.language : null;
    },
    endedByRequest
  });
  return {
    controller,
    states,
    recordings,
    send,
    release,
    close,
    endedByRequest,
    transcribe,
    speak: (value: "speech" | "silence") => activity(value)
  };
}

const flush = async () => {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
};

describe("ending a call by voice", () => {
  it("says a farewell, releases the microphone and ends without sending anything", async () => {
    const h = harness(async () => true);
    h.controller.start();
    await flush();
    h.speak("speech");
    h.speak("silence");
    await flush();
    await flush();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.release).toHaveBeenCalled();
    expect(h.close).toHaveBeenCalledOnce();
    expect(h.states.at(-1)).toBe("off");
    expect(h.endedByRequest).toHaveBeenCalledOnce();
    // No microphone is left open: every recording was cancelled or stopped.
    expect(
      h.recordings.every(
        (recording) =>
          recording.stop.mock.calls.length > 0 || recording.cancel.mock.calls.length > 0
      )
    ).toBe(true);
  });

  it("ends within the farewell bound even when the farewell never finishes", async () => {
    vi.useFakeTimers();
    try {
      const h = harness(() => new Promise<boolean>(() => undefined));
      h.controller.start();
      await flush();
      h.speak("speech");
      h.speak("silence");
      await flush();
      await flush();
      expect(h.states.at(-1)).not.toBe("off");
      await vi.advanceTimersByTimeAsync(2_500);
      expect(h.states.at(-1)).toBe("off");
      expect(h.endedByRequest).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends even when the farewell cannot be spoken", async () => {
    const h = harness(async () => {
      throw new Error("no voice");
    });
    h.controller.start();
    await flush();
    h.speak("speech");
    h.speak("silence");
    await flush();
    await flush();
    expect(h.states.at(-1)).toBe("off");
  });

  it("a manual hang-up during the farewell ends the call once", async () => {
    let finish!: (value: boolean) => void;
    const h = harness(() => new Promise<boolean>((resolve) => (finish = resolve)));
    h.controller.start();
    await flush();
    h.speak("speech");
    h.speak("silence");
    await flush();
    await flush();
    h.controller.stop();
    finish(true);
    await flush();
    expect(h.close).toHaveBeenCalledOnce();
    expect(h.endedByRequest).not.toHaveBeenCalled();
  });

  it("an ordinary turn still goes to the agent", async () => {
    const h = harness(async () => true);
    h.transcribe.mockResolvedValueOnce("Amani, say goodbye to the customer");
    h.controller.start();
    await flush();
    h.speak("speech");
    h.speak("silence");
    await flush();
    expect(h.send).toHaveBeenCalledWith("Amani, say goodbye to the customer");
    h.controller.stop();
  });

  it("has a fixed farewell in both languages", () => {
    expect(callFarewellText.en).toMatch(/goodbye/i);
    expect(callFarewellText.sw).toMatch(/kwaheri/i);
  });
});
