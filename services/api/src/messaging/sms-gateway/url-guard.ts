import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * SSRF guard for gateway base URLs (Phase 16). A gateway URL is operator- or user-supplied and
 * the API sends credentials to it, so it must be public HTTPS on a standard port and must not
 * resolve to a private, loopback, link-local, CGNAT, multicast or cloud-metadata address.
 */
export class GatewayUrlError extends Error {
  constructor(
    readonly code:
      | "gateway_url_invalid"
      | "gateway_url_insecure"
      | "gateway_url_private"
      | "gateway_url_not_allowed",
    message: string
  ) {
    super(message);
    this.name = "GatewayUrlError";
  }
}

export type HostResolver = (hostname: string) => Promise<string[]>;

const defaultResolver: HostResolver = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);

export async function assertSafeGatewayUrl(
  raw: string,
  options: { allowedHosts?: readonly string[]; resolve?: HostResolver } = {}
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new GatewayUrlError("gateway_url_invalid", "Enter a valid gateway URL.");
  }
  if (url.protocol !== "https:") {
    throw new GatewayUrlError("gateway_url_insecure", "The gateway URL must use HTTPS.");
  }
  if (url.username !== "" || url.password !== "") {
    throw new GatewayUrlError("gateway_url_invalid", "Do not put credentials in the URL.");
  }
  if (url.search !== "" || url.hash !== "") {
    throw new GatewayUrlError("gateway_url_invalid", "The gateway URL cannot have a query.");
  }
  if (url.port !== "" && url.port !== "443" && url.port !== "8443") {
    throw new GatewayUrlError("gateway_url_not_allowed", "Use the standard HTTPS port.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname === "metadata.google.internal"
  ) {
    throw new GatewayUrlError("gateway_url_private", "The gateway must be publicly reachable.");
  }
  if (options.allowedHosts !== undefined && options.allowedHosts.length > 0) {
    if (!options.allowedHosts.includes(hostname)) {
      throw new GatewayUrlError("gateway_url_not_allowed", "This gateway host is not allowed.");
    }
  }
  const addresses =
    isIP(hostname) !== 0 ? [hostname] : await (options.resolve ?? defaultResolver)(hostname);
  if (addresses.length === 0 || addresses.some(isNonPublicAddress)) {
    throw new GatewayUrlError("gateway_url_private", "The gateway must be publicly reachable.");
  }
  return url;
}

export function isNonPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isNonPublicIpv4(address);
  if (version === 6) {
    const value = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(value);
    if (mapped?.[1] !== undefined) return isNonPublicIpv4(mapped[1]);
    return (
      value === "::" ||
      value === "::1" ||
      value.startsWith("fe8") ||
      value.startsWith("fe9") ||
      value.startsWith("fea") ||
      value.startsWith("feb") ||
      value.startsWith("fc") ||
      value.startsWith("fd") ||
      value.startsWith("ff") ||
      value.startsWith("64:ff9b:") ||
      value.startsWith("2001:db8") ||
      value.startsWith("::ffff:")
    );
  }
  return true;
}

function isNonPublicIpv4(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split(".").map((part) => Number.parseInt(part, 10));
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}
