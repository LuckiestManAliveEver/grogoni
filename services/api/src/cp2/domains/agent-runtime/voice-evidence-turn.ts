import { validateRuntimeToolInput, type RuntimeToolProposal } from "@grogoni/tool-core";

/**
 * A voice note turn (voicecom P2.1): the transcript is untrusted evidence, so whatever was
 * proposed (by the model or any deterministic parser) is narrowed to a clarification. Acting on
 * spoken words needs a separate text message that the person typed and sent.
 */
export function voiceEvidenceOnlyProposal<P extends RuntimeToolProposal>(
  proposal: P,
  voiceEvidenceOnly: boolean | undefined
): P | RuntimeToolProposal {
  if (!voiceEvidenceOnly || proposal.toolName === "unknown.clarify") return proposal;
  return {
    toolName: "unknown.clarify",
    input: {},
    reason: "Please send a separate text message to request an action.",
    validation: validateRuntimeToolInput("unknown.clarify", {})
  };
}

/**
 * A live voice call turn (content.interaction voice_live): the transcript is the person's own
 * request, so it may act exactly like a typed one, except that anything not read-only waits for an
 * explicit confirmation tap. A transcription can mishear an amount, quantity or name, and spoken
 * words alone must never move money, stock or debt.
 */
export function liveVoiceRequiresConfirmation(
  liveVoice: boolean | undefined,
  definition: { readOnly: boolean }
): boolean {
  return liveVoice === true && !definition.readOnly;
}

/** Appended to the model's view of a live voice turn (never to what is stored or shown). */
export const liveVoiceModelNote =
  "\n\n(This message was spoken in a live voice call and transcribed automatically, so words, " +
  "numbers and names may be misheard. Your reply will be read aloud: answer briefly in plain " +
  "sentences without tables, lists or links. Before any change to sales, stock, money or debts, " +
  "repeat back the amounts, quantities and names you understood.)";
