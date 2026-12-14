const createVerb =
  /\b(add|create|record|register|set\s+up|draft|new|log|ongeza|sajili|rekodi|andika|tengeneza)\b/iu;
const recordNoun =
  /\b(products?|items?|customers?|clients?|suppliers?|vendors?|invoices?|sales?|purchases?|bidhaa|mteja|wateja|msambazaji|wasambazaji|ankara|mauzo|ununuzi)\b/giu;
const negation = /\b(do not|don't|dont|never|cancel|stop|usi\w*|hapana)\b/iu;
// Information questions ("show my new products and customers") stay chat; "can you add ...?" is
// still a request.
const question = /^\s*(how|what|which|who|when|where|why|show|list|any|did|nini|lini|wapi)\b/iu;

/**
 * Whether a chat message asks for several business records at once: a create verb and at least
 * two record mentions ("add supplier Mama Njeri and product Rice"), or one plural record with a
 * list ("add customers Ann and Bob"). A single record stays an ordinary chat turn.
 */
export function looksLikeBusinessRecordsRequest(text: string): boolean {
  if (text.length > 4000 || !createVerb.test(text) || negation.test(text) || question.test(text))
    return false;
  const nouns = [...text.matchAll(recordNoun)];
  if (nouns.length >= 2) return true;
  return (
    nouns.length === 1 &&
    /s$|^(wateja|wasambazaji|bidhaa)$/iu.test(nouns[0]![0]) &&
    /(\band\b|\bna\b|,)/iu.test(text)
  );
}
