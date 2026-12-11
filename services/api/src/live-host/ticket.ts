import { createHmac, timingSafeEqual } from "node:crypto";
import type { LiveHostScenario } from "@grogoni/shared-types";

/**
 * A live host ticket: what the storefront route (which reads the shop's data) hands a visitor, so
 * the showrunner and video-handshake routes (which hold no database connection, like guest voice)
 * can trust the product facts and the host without reading them again. The scenario is in the
 * ticket and signed, so a visitor cannot make the host say facts the shop did not give.
 */
export interface LiveHostTicketClaims {
  v: 1;
  /** The storefront capability it was issued to: rate limits count per capability. */
  capabilityId: string;
  businessId: string;
  /** Milliseconds since the epoch. */
  exp: number;
  scenario: LiveHostScenario;
}

const maxTicketChars = 16_000;

function sign(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function signLiveHostTicket(key: Buffer, claims: LiveHostTicketClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${sign(key, payload)}`;
}

/** The claims of a well-formed, correctly signed, unexpired ticket; otherwise null. */
export function verifyLiveHostTicket(
  key: Buffer,
  ticket: unknown,
  now: number = Date.now()
): LiveHostTicketClaims | null {
  if (typeof ticket !== "string" || ticket.length === 0 || ticket.length > maxTicketChars)
    return null;
  const [payload, signature, extra] = ticket.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(key, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let claims: LiveHostTicketClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as LiveHostTicketClaims;
  } catch {
    return null;
  }
  if (
    claims?.v !== 1 ||
    typeof claims.capabilityId !== "string" ||
    typeof claims.businessId !== "string" ||
    typeof claims.exp !== "number" ||
    claims.exp <= now ||
    typeof claims.scenario !== "object" ||
    claims.scenario === null ||
    !Array.isArray(claims.scenario.products)
  )
    return null;
  return claims;
}
