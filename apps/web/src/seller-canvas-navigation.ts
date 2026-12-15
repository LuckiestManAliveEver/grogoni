import type { VoiceDestination } from "./messaging/voice-destinations";

/**
 * The seller canvas's typed navigation (docs/frontend/frontend.md, "Seller canvas"): on the
 * one-canvas home there is no menu, so a message that is only a navigation phrase ("fungua
 * mipangilio", "open my customers") opens that module instead of being sent. The phrases and
 * rules are the voice call's (messaging/voice-navigation.ts), loaded on first use like the call's.
 *
 * Resolves true when it navigated. Anything else - not a whole navigation phrase, a module this
 * owner cannot open, or a phrase table that failed to load - resolves false, and the caller sends
 * the words to the agent as an ordinary message.
 */
export async function openCanvasDestination(
  draft: string,
  navigation: { available: readonly VoiceDestination[]; go(destination: VoiceDestination): void },
  names: ReadonlyArray<string | null | undefined> = []
): Promise<boolean> {
  try {
    const { detectNavigation } = await import("./messaging/voice-navigation");
    const command = detectNavigation(draft, new Set(navigation.available), names);
    if (command === null) return false;
    navigation.go(command.destination);
    return true;
  } catch {
    return false;
  }
}
