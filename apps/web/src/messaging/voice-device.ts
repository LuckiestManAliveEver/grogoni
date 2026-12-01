import { detectCapabilitySettings } from "../capability-profile";

/**
 * How a voice call adapts to the phone and the network it runs on. Read from what the browser
 * already exposes to every page (data saver, connection class, approximate memory and cores, via
 * capability-profile.ts); nothing is stored or sent anywhere, so it is not a fingerprint.
 *
 * - Constrained (data saver, 2G, 2 GB of memory or less, 2 cores or fewer): no Silero (its 15 MB
 *   WebAssembly runtime and model stay unloaded, the loudness detector listens), no orb animation,
 *   and recordings at 16 kbps.
 * - Otherwise recordings at 24 kbps. Opus at these rates is made for speech; the browser default
 *   (about 128 kbps) costs five times the data for the same words.
 * - Data saver or a 2G connection: replies are read by the device's own voice where it has one
 *   (server speech downloads about 1 MB per 1,000 characters).
 */
export interface VoiceDeviceProfile {
  constrained: boolean;
  saveData: boolean;
  slowNetwork: boolean;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function voiceDeviceProfile(): VoiceDeviceProfile {
  const connection = (
    globalThis.navigator as (Navigator & { connection?: NetworkInformationLike }) | undefined
  )?.connection;
  let constrained = false;
  try {
    constrained = detectCapabilitySettings().profile === "constrained";
  } catch {
    // No window (a worker or a test): assume a capable device; data saver is still honoured.
  }
  const saveData = connection?.saveData === true;
  const slowNetwork = ["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
  return { constrained: constrained || saveData || slowNetwork, saveData, slowNetwork };
}

/** Opus bit rate for a call's recordings. */
export function callRecordingBitsPerSecond(
  profile: VoiceDeviceProfile = voiceDeviceProfile()
): number {
  return profile.constrained ? 16_000 : 24_000;
}

/** Whether replies should be read by the device's own voice before trying server speech. */
export function preferDeviceVoice(profile: VoiceDeviceProfile = voiceDeviceProfile()): boolean {
  return profile.saveData || profile.slowNetwork;
}
