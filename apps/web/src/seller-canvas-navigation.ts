import { detectNavigation } from "./messaging/voice-navigation";
import type { VoiceDestination } from "./messaging/voice-destinations";

/**
 * The seller canvas's typed navigation (docs/frontend/frontend.md, "Seller canvas"): on the
 * one-canvas home there is no menu, so a message that is only a navigation phrase ("fungua
 * mipangilio", "open my customers") opens that module instead of being sent. The phrases and
 * rules are the voice call's (messaging/voice-navigation.ts).
 *
 * Synchronous on purpose: the phrase table ships with the canvas, so deciding never delays a
 * message, and a send always goes to the conversation that was open when the owner pressed send.
 *
 * Returns true when it navigated. Anything else - not a whole navigation phrase, or a module this
 * owner cannot open - returns false, and the caller sends the words to the agent as usual.
 */
export function openCanvasDestination(
  draft: string,
  navigation: { available: readonly VoiceDestination[]; go(destination: VoiceDestination): void },
  names: ReadonlyArray<string | null | undefined> = []
): boolean {
  const command = detectNavigation(draft, new Set(navigation.available), names);
  if (command === null) return false;
  navigation.go(command.destination);
  return true;
}
