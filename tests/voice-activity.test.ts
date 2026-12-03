import { afterEach, describe, expect, it } from "vitest";
import {
  VoiceActivityDetector,
  initialNoiseFloor,
  speechLevel
} from "../apps/web/src/messaging/voice-activity";
import {
  endOfTurnSilenceMs,
  readPausePreference,
  savePausePreference
} from "../apps/web/src/messaging/voice-turn-taking";

/** Feeds `level` every 20 ms (about what requestAnimationFrame does) from `from` to `to`. */
function feed(
  detector: VoiceActivityDetector,
  level: number,
  from: number,
  to: number,
  playing = false
) {
  const events: Array<[number, string]> = [];
  for (let now = from; now < to; now += 20) {
    const event = detector.sample(level, now, playing);
    if (event) events.push([now, event]);
  }
  return events;
}

afterEach(() => savePausePreference("normal"));

describe("voice activity detection", () => {
  it("ignores a brief click and detects sustained speech followed by silence", () => {
    const detector = new VoiceActivityDetector();
    expect(detector.sample(0.1, 0)).toBeNull();
    expect(detector.sample(0, 40)).toBeNull();
    expect(feed(detector, 0.1, 100, 600)).toEqual([[220, "speech"]]);
    const end = feed(detector, 0, 600, 3000);
    // About 0.5 s of speech: a 0.75 s pause ends it (at the first 20 ms sample after).
    expect(end.map(([, event]) => event)).toEqual(["silence"]);
    const due = 580 + endOfTurnSilenceMs(480);
    expect(end[0]![0]).toBeGreaterThanOrEqual(due);
    expect(end[0]![0]).toBeLessThan(due + 20);
  });

  it("says how long the voice had been quiet when it reports the end of a turn", () => {
    const detector = new VoiceActivityDetector();
    feed(detector, 0.1, 0, 500);
    const [[at]] = feed(detector, 0, 500, 4000) as [[number, string]];
    // The last loud sample was at 480 ms.
    expect(detector.quietMs).toBe(at - 480);
    expect(detector.quietMs).toBeGreaterThanOrEqual(endOfTurnSilenceMs(480));
    expect(detector.quietMs).toBeLessThan(endOfTurnSilenceMs(480) + 20);
  });

  it("a short answer ends quickly, a long request allows a longer thinking pause", () => {
    const short = new VoiceActivityDetector();
    feed(short, 0.1, 0, 300); // "Yes"
    const shortEnd = feed(short, 0, 300, 3000)[0]![0] - 280;
    const long = new VoiceActivityDetector();
    feed(long, 0.1, 0, 6000); // a long order
    const longEnd = feed(long, 0, 6000, 9000)[0]![0] - 5980;
    expect(shortEnd).toBeLessThan(800);
    expect(longEnd).toBeGreaterThanOrEqual(1_200);
    expect(longEnd).toBeLessThanOrEqual(1_420);
  });

  it("a mid-sentence pause shorter than the end-of-turn pause does not end the turn", () => {
    const detector = new VoiceActivityDetector();
    feed(detector, 0.1, 0, 4000);
    expect(feed(detector, 0, 4000, 4900)).toEqual([]); // thinking...
    expect(feed(detector, 0.1, 4900, 6000)).toEqual([]); // ...and goes on
    expect(feed(detector, 0, 6000, 8000).map(([, event]) => event)).toEqual(["silence"]);
  });

  it("a cough is noise, not an utterance", () => {
    const detector = new VoiceActivityDetector();
    expect(feed(detector, 0.1, 0, 160).map(([, event]) => event)).toEqual(["speech"]);
    expect(feed(detector, 0, 160, 2000).map(([, event]) => event)).toEqual(["noise"]);
  });

  it("detects quieter sustained speech in a quiet room", () => {
    const detector = new VoiceActivityDetector();
    feed(detector, 0.001, 0, 2000);
    expect(feed(detector, 0.02, 2000, 2600).map(([, event]) => event)).toEqual(["speech"]);
    expect(feed(detector, 0, 2600, 4000).map(([, event]) => event)).toEqual(["silence"]);
  });

  it("adapts to a noisy shop: steady background is not speech, a voice over it is", () => {
    const detector = new VoiceActivityDetector();
    expect(detector.noiseFloor).toBe(initialNoiseFloor);
    // A fridge and a street outside, just above the quiet-room speech level.
    const background = speechLevel * 0.9;
    expect(feed(detector, background, 0, 8000)).toEqual([]);
    expect(detector.noiseFloor).toBeGreaterThan(background * 0.8);
    expect(detector.startLevel()).toBeGreaterThan(speechLevel * 2);
    // The same quiet voice that counts in a quiet room is lost in this noise...
    expect(feed(detector, 0.02, 8000, 8600)).toEqual([]);
    // ...a normal voice is heard.
    expect(feed(detector, 0.08, 8600, 9200).map(([, event]) => event)).toEqual(["speech"]);
  });

  it("keeps trailing quieter syllables in the utterance (hysteresis)", () => {
    const detector = new VoiceActivityDetector();
    feed(detector, 0.05, 0, 1000);
    // Fading to 70% of the start level does not count as the pause.
    expect(feed(detector, detector.startLevel() * 0.7, 1000, 2500)).toEqual([]);
  });

  it("while the agent speaks, an echo burst does not interrupt, a sustained voice does", () => {
    const detector = new VoiceActivityDetector();
    expect(feed(detector, 0.06, 0, 200, true)).toEqual([]);
    feed(detector, 0, 200, 3000, true);
    expect(feed(detector, 0.06, 3000, 3400, true).map(([, event]) => event)).toEqual(["speech"]);
  });
});

describe("end-of-turn pause", () => {
  it("grows from 0.7 s to 1.4 s with the utterance, scaled by the person's preference", () => {
    expect(endOfTurnSilenceMs(0, "normal")).toBe(700);
    expect(endOfTurnSilenceMs(3_000, "normal")).toBe(1_000);
    expect(endOfTurnSilenceMs(60_000, "normal")).toBe(1_400);
    expect(endOfTurnSilenceMs(0, "short")).toBe(525);
    expect(endOfTurnSilenceMs(60_000, "long")).toBe(1_960);
  });

  it("remembers the preference", () => {
    savePausePreference("long");
    expect(readPausePreference()).toBe("long");
    expect(endOfTurnSilenceMs(0)).toBe(980);
  });
});
