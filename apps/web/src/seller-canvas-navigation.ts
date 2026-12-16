import { detectNavigation } from "./messaging/voice-navigation";
import type { VoiceDestination } from "./messaging/voice-destinations";
import { parseHistoryAsk, type HistoryAsk } from "./seller-history";

/**
 * The seller canvas's typed navigation (docs/frontend/frontend.md, "Seller canvas"): on the
 * one-canvas home there is no menu, so a message that is only a navigation phrase ("fungua
 * mipangilio", "open my customers") opens that module instead of being sent. The phrases and
 * rules are the voice call's (messaging/voice-navigation.ts). In My Assistant a whole message that
 * asks for someone's history ("nionyeshe kila kitu na Kamau mwezi huu") gets the history card
 * (seller-history.tsx, PR 8).
 *
 * Synchronous on purpose: the phrase table ships with the canvas, so deciding never delays a
 * message, and a send always goes to the conversation that was open when the owner pressed send.
 *
 * Returns true when it handled the words. Anything else - not a whole navigation phrase, or a
 * module this owner cannot open - returns false, and the caller sends the words to the agent as
 * usual. If a history card cannot be posted, `unhandled` sends the words instead.
 */
export function openCanvasDestination(
  draft: string,
  navigation: {
    available: readonly VoiceDestination[];
    go(destination: VoiceDestination): void;
    askHistory?: (ask: HistoryAsk) => Promise<void>;
  },
  names: ReadonlyArray<string | null | undefined> = [],
  unhandled: () => void = () => undefined
): boolean {
  const history = navigation.askHistory ? parseHistoryAsk(draft) : null;
  if (history !== null && navigation.askHistory) {
    navigation.askHistory(history).catch(unhandled);
    return true;
  }
  const command = detectNavigation(draft, new Set(navigation.available), names);
  if (command === null) return false;
  navigation.go(command.destination);
  return true;
}
