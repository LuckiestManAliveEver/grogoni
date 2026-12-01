import { describe, expect, it } from "vitest";
import { VoiceActivityDetector } from "../apps/web/src/messaging/voice-activity";

describe("voice activity detection", () => {
  it("ignores a brief click and detects sustained speech followed by silence", () => {
    const detector = new VoiceActivityDetector();
    expect(detector.sample(0.1, 0)).toBeNull();
    expect(detector.sample(0, 40)).toBeNull();
    expect(detector.sample(0.1, 100)).toBeNull();
    expect(detector.sample(0.1, 220)).toBe("speech");
    expect(detector.sample(0, 1119)).toBeNull();
    expect(detector.sample(0, 1120)).toBe("silence");
    expect(detector.sample(0, 3000)).toBeNull();
  });

  it("waits for a pause after the most recent speech", () => {
    const detector = new VoiceActivityDetector();
    detector.sample(0.1, 0);
    detector.sample(0.1, 120);
    detector.sample(0.1, 600);
    expect(detector.sample(0, 1499)).toBeNull();
    expect(detector.sample(0, 1500)).toBe("silence");
  });

  it("detects quieter sustained speech", () => {
    const detector = new VoiceActivityDetector();
    expect(detector.sample(0.02, 0)).toBeNull();
    expect(detector.sample(0.02, 120)).toBe("speech");
    expect(detector.sample(0, 1020)).toBe("silence");
  });
});
