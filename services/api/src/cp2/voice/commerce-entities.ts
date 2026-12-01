import { normalizeWords, wordErrorRate } from "./word-error-rate.js";

/**
 * Commerce-critical entities in a transcript, for the human-speech evaluation (Phase 8): money
 * amounts, quantities with their units, and named people or businesses. Word error rate alone
 * hides the errors that matter: "KES 1,500" heard as "KES 15,000" is one wrong word, and a
 * transaction gone badly wrong. Both sides (the reference and what the transcriber heard) go
 * through the same extractor, so only real differences count.
 *
 * Reads English number words and numerals (word-error-rate.ts normalizeWords) and Kiswahili
 * numerals ("shilingi elfu moja mia tano" = 1500, "kumi na tano" = 15), so code-switched speech
 * is compared on its values, not its words.
 */

const swUnits: Readonly<Record<string, number>> = {
  sifuri: 0,
  moja: 1,
  mbili: 2,
  tatu: 3,
  nne: 4,
  tano: 5,
  sita: 6,
  saba: 7,
  nane: 8,
  tisa: 9,
  // Agreement forms used when counting things ("magunia mawili", "wateja watatu", "vitu vinne").
  mawili: 2,
  matatu: 3,
  manne: 4,
  matano: 5,
  wawili: 2,
  watatu: 3,
  wanne: 4,
  watano: 5,
  viwili: 2,
  vitatu: 3,
  vinne: 4,
  vitano: 5
};
const swTens: Readonly<Record<string, number>> = {
  kumi: 10,
  ishirini: 20,
  thelathini: 30,
  arobaini: 40,
  hamsini: 50,
  sitini: 60,
  sabini: 70,
  themanini: 80,
  tisini: 90
};
const swScales: Readonly<Record<string, number>> = {
  elfu: 1_000,
  laki: 100_000,
  milioni: 1_000_000
};

/** A Kiswahili number below 1000 at `at` ("mia tatu hamsini na tano"), or null. */
function readSwBelowThousand(words: string[], at: number): { value: number; next: number } | null {
  let value = 0;
  let index = at;
  let found = false;
  if (words[index] === "mia") {
    found = true;
    index += 1;
    const hundreds = swUnits[words[index] ?? ""];
    value += 100 * (hundreds ?? 1);
    if (hundreds !== undefined) index += 1;
    if (
      words[index] === "na" &&
      (swTens[words[index + 1] ?? ""] ?? swUnits[words[index + 1] ?? ""]) !== undefined
    )
      index += 1;
  }
  const tens = swTens[words[index] ?? ""];
  if (tens !== undefined) {
    found = true;
    value += tens;
    index += 1;
    const unit = words[index] === "na" ? swUnits[words[index + 1] ?? ""] : undefined;
    if (unit !== undefined) {
      value += unit;
      index += 2;
    }
  } else {
    const unit = swUnits[words[index] ?? ""];
    if (unit !== undefined) {
      found = true;
      value += unit;
      index += 1;
    }
  }
  return found ? { value, next: index } : null;
}

/** A Kiswahili number at `at` ("elfu moja mia tano", "laki mbili", "elfu kumi"), or null. */
function readSwNumber(words: string[], at: number): { value: number; next: number } | null {
  let total = 0;
  let index = at;
  let found = false;
  for (;;) {
    const scale = swScales[words[index] ?? ""];
    if (scale !== undefined) {
      const multiplier = readSwBelowThousand(words, index + 1);
      total += scale * (multiplier?.value ?? 1);
      index = multiplier?.next ?? index + 1;
      found = true;
      if (words[index] === "na") {
        const after = words[index + 1] ?? "";
        if (swScales[after] !== undefined || readSwBelowThousand(words, index + 1)) index += 1;
      }
      continue;
    }
    const small = readSwBelowThousand(words, index);
    if (small) {
      total += small.value;
      index = small.next;
      found = true;
    }
    break;
  }
  return found ? { value: total, next: index } : null;
}

/** Words lowercased, with numbers (English, numerals, Kiswahili) as digit strings. */
export function commerceTokens(text: string): string[] {
  const words = normalizeWords(text);
  const out: string[] = [];
  for (let index = 0; index < words.length;) {
    const sw = readSwNumber(words, index);
    if (sw) {
      out.push(String(sw.value));
      index = sw.next;
    } else {
      out.push(words[index]!);
      index += 1;
    }
  }
  return out;
}

const currencyWords = new Set([
  "kes",
  "ksh",
  "kshs",
  "sh",
  "shs",
  "shillings",
  "shilling",
  "shilingi",
  "bob"
]);
const unitSynonyms: Readonly<Record<string, string>> = {
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilos: "kg",
  kilogram: "kg",
  kilograms: "kg",
  litre: "l",
  litres: "l",
  liter: "l",
  liters: "l",
  lita: "l",
  crate: "crate",
  crates: "crate",
  kreti: "crate",
  bag: "bag",
  bags: "bag",
  gunia: "bag",
  magunia: "bag",
  packet: "packet",
  packets: "packet",
  pakiti: "packet",
  loaf: "loaf",
  loaves: "loaf",
  mkate: "loaf",
  mikate: "loaf",
  piece: "piece",
  pieces: "piece",
  box: "box",
  boxes: "box",
  sanduku: "box",
  dozen: "dozen",
  dazeni: "dozen",
  tray: "tray",
  trays: "tray",
  bottle: "bottle",
  bottles: "bottle",
  chupa: "bottle"
};

export interface CommerceEntities {
  /** Money amounts, in shillings, in the order said. */
  amounts: number[];
  /** "2 crate", "20 kg": a number and the unit right after it. */
  quantities: string[];
}

const isNumber = (token: string | undefined): token is string =>
  token !== undefined && /^\d+(\.\d+)?$/u.test(token);

export function extractCommerceEntities(text: string): CommerceEntities {
  const tokens = commerceTokens(text);
  const amounts: number[] = [];
  const quantities: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (!isNumber(token)) continue;
    const before = tokens[index - 1];
    const after = tokens[index + 1];
    // "KES 1500", "1500 shillings", "shilingi 1500" (Kiswahili puts the currency first).
    if ((before && currencyWords.has(before)) || (after && currencyWords.has(after))) {
      amounts.push(Number(token));
      continue;
    }
    // "2 crates", or Kiswahili's noun-first order: "magunia 2" ("magunia mawili").
    const unit =
      (after ? unitSynonyms[after] : undefined) ?? (before ? unitSynonyms[before] : undefined);
    if (unit) quantities.push(`${Number(token)} ${unit}`);
  }
  return { amounts, quantities };
}

const sameMultiset = (left: readonly (string | number)[], right: readonly (string | number)[]) =>
  left.length === right.length &&
  [...left].map(String).sort().join("|") === [...right].map(String).sort().join("|");

export interface RecordingScore {
  wer: number;
  amounts: { expected: number[]; heard: number[]; ok: boolean };
  quantities: { expected: string[]; heard: string[]; ok: boolean };
  /** Each expected name (person, shop, supplier): whether it was heard. Names stay out of reports. */
  names: { expected: number; heard: number; ok: boolean };
  /** No amount, quantity or name was lost, invented or changed. */
  criticalOk: boolean;
}

/** Scores one transcription against what was actually said. */
export function scoreRecording(
  reference: string,
  hypothesis: string,
  names: readonly string[] = []
): RecordingScore {
  const expected = extractCommerceEntities(reference);
  const heard = extractCommerceEntities(hypothesis);
  const heardText = ` ${normalizeWords(hypothesis).join(" ")} `;
  const namesHeard = names.filter((name) =>
    heardText.includes(` ${normalizeWords(name).join(" ")} `)
  ).length;
  const amountsOk = sameMultiset(expected.amounts, heard.amounts);
  const quantitiesOk = sameMultiset(expected.quantities, heard.quantities);
  const namesOk = namesHeard === names.length;
  return {
    wer: wordErrorRate(reference, hypothesis),
    amounts: { expected: expected.amounts, heard: heard.amounts, ok: amountsOk },
    quantities: { expected: expected.quantities, heard: heard.quantities, ok: quantitiesOk },
    names: { expected: names.length, heard: namesHeard, ok: namesOk },
    criticalOk: amountsOk && quantitiesOk && namesOk
  };
}
