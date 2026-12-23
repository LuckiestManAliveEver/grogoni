// Creating or editing records. Ambiguous verbs ("set", "reduce", "fix") stay ordinary chat.
const recordVerb =
  /\b(add|create|record|register|set\s+up|draft|new|log|change|update|edit|rename|ongeza|sajili|rekodi|andika|tengeneza|badilisha|rekebisha|hariri)\b/iu;
const recordNoun =
  /\b(products?|items?|customers?|clients?|suppliers?|vendors?|invoices?|sales?|purchases?|bidhaa|mteja|wateja|msambazaji|wasambazaji|ankara|mauzo|ununuzi)\b/giu;
const negation = /\b(do not|don't|dont|never|cancel|stop|usi\w*|hapana)\b/iu;
// Information questions ("show my new products and customers") stay chat; "can you add ...?" is
// still a request.
const question = /^\s*(how|what|which|who|when|where|why|show|list|any|did|nini|lini|wapi)\b/iu;

/**
 * Whether a chat message asks to create or edit several business records at once: a create or
 * edit verb and at least two record mentions ("add supplier Mama Njeri and change product Rice's
 * price"), or one plural record with a list ("update customers Ann and Bob"). A single record
 * stays an ordinary chat turn.
 */
export function looksLikeBusinessRecordsRequest(text: string): boolean {
  if (text.length > 4000 || !recordVerb.test(text) || negation.test(text) || question.test(text))
    return false;
  const nouns = [...text.matchAll(recordNoun)];
  if (nouns.length >= 2) return true;
  return (
    nouns.length === 1 &&
    /s$|^(wateja|wasambazaji|bidhaa)$/iu.test(nouns[0]![0]) &&
    /(\band\b|\bna\b|,)/iu.test(text)
  );
}
