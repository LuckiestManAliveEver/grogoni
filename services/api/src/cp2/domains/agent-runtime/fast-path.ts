/**
 * The conversational fast path (docs/performance/fast-path.md).
 *
 * An agent turn normally offers the model every tool the shop enabled (73 by default, about 7,200
 * characters of tool instructions and worked examples) plus business records retrieved for the
 * message. A greeting or a thank-you needs neither. For those messages the turn offers the model
 * no tools and no retrieved records; it keeps the shop's own instructions, its owner corrections
 * and the conversation history, so the reply still sounds like this shop.
 *
 * Deliberately narrow and deterministic: no model is asked to classify. The whole message must be
 * small talk; anything else, including a greeting followed by a question, takes the full path.
 * Words that can answer a pending confirmation ("yes", "ok", "sawa", "ndio") never match. The fast
 * path can only take capabilities away, so it cannot bypass a permission or an approval.
 */

export type FastPathKind = "greeting" | "thanks" | "farewell" | "wellbeing";

const greetings = [
  "hi",
  "hello",
  "hey",
  "hallo",
  "hola",
  "good morning",
  "good afternoon",
  "good evening",
  "morning",
  "habari",
  "habari yako",
  "habari zako",
  "habari ya asubuhi",
  "habari ya mchana",
  "habari ya jioni",
  "habari gani",
  "hujambo",
  "hamjambo",
  "jambo",
  "mambo",
  "mambo vipi",
  "vipi",
  "sasa",
  "sasa vipi",
  "niaje",
  "niaje bro",
  "salama",
  "shikamoo",
  "greetings"
];
const wellbeing = [
  "how are you",
  "how are you doing",
  "how is it going",
  "hows it going",
  "how have you been",
  "uko aje",
  "uko poa",
  "uko sawa",
  "unaendeleaje",
  "u good"
];
const thanks = [
  "thanks",
  "thank you",
  "thank you so much",
  "thank you very much",
  "thanks a lot",
  "many thanks",
  "thx",
  "asante",
  "asante sana",
  "asanti",
  "nashukuru",
  "shukran"
];
const farewells = [
  "bye",
  "goodbye",
  "bye bye",
  "see you",
  "see you later",
  "good night",
  "goodnight",
  "kwaheri",
  "tutaonana",
  "usiku mwema",
  "lala salama",
  "baadaye"
];
/** Words that may follow a greeting without changing what it asks. */
const addressees = new Set([
  "there",
  "friend",
  "boss",
  "bro",
  "sis",
  "mate",
  "rafiki",
  "grogoni",
  "assistant",
  "daemon"
]);

const phraseKinds = new Map<string, FastPathKind>([
  ...greetings.map((phrase) => [phrase, "greeting"] as const),
  ...wellbeing.map((phrase) => [phrase, "wellbeing"] as const),
  ...thanks.map((phrase) => [phrase, "thanks"] as const),
  ...farewells.map((phrase) => [phrase, "farewell"] as const)
]);

/** Longest message considered at all: past this it is not small talk. */
export const fastPathMaxCharacters = 60;

function normalize(message: string): string {
  return message
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/gu, "")
    .replace(/['’]/gu, "")
    .replace(/[^a-z\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * The kind of small talk the whole message is, or null. A message may chain up to three small-talk
 * phrases ("hi, how are you", "asante sana, kwaheri"), each optionally followed by an addressee.
 * Digits, currency or any other word make it null.
 */
export function classifyFastPath(message: string): FastPathKind | null {
  if (message.length > fastPathMaxCharacters) return null;
  // Numbers are quantities, prices or phone numbers: never small talk.
  if (/\d/u.test(message)) return null;
  const words = normalize(message).split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 10) return null;
  const kinds: FastPathKind[] = [];
  let index = 0;
  while (index < words.length) {
    let matched = 0;
    // Longest phrase first, so "thank you very much" wins over "thank you".
    for (let length = Math.min(5, words.length - index); length > 0; length -= 1) {
      const kind = phraseKinds.get(words.slice(index, index + length).join(" "));
      if (kind !== undefined) {
        kinds.push(kind);
        matched = length;
        break;
      }
    }
    if (matched === 0) {
      if (kinds.length > 0 && addressees.has(words[index]!)) {
        index += 1;
        continue;
      }
      return null;
    }
    index += matched;
  }
  if (kinds.length === 0 || kinds.length > 3) return null;
  return kinds[0]!;
}

/**
 * The fast path for one runtime turn, or null: only when the turn will ask the model and no
 * command or proposal claimed the message. Never for a voice-evidence turn, a confirmation,
 * channel evidence, a portable skill or catalogue, or a shop with a production model template.
 */
export function fastPathForTurn(
  input: {
    message: string;
    voiceEvidenceOnly?: boolean;
    confirmationToken?: string;
    channelEvidence?: unknown;
    portableSkill?: unknown;
    portableCatalog?: unknown;
  },
  intent: string,
  modelTemplate: unknown,
  /** False when a command or proposal already answers the message without the model. */
  willCallModel: boolean
): FastPathKind | null {
  if (
    !willCallModel ||
    intent !== "unknown" ||
    input.voiceEvidenceOnly === true ||
    input.confirmationToken !== undefined ||
    input.channelEvidence !== undefined ||
    input.portableSkill !== undefined ||
    input.portableCatalog !== undefined ||
    (modelTemplate !== undefined && modelTemplate !== null)
  )
    return null;
  return classifyFastPath(input.message);
}

/** The `intent.routed` telemetry fields: which path the turn took. */
export function fastPathTelemetry(kind: FastPathKind | null) {
  return { executionPath: kind === null ? "full" : "fast", fastPathKind: kind };
}
