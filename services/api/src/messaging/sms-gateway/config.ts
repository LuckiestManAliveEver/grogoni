import { androidSmsGatewayUpstream } from "./upstream-versions.js";

/**
 * Feature flags and deployment settings (Phase 18). Every flag defaults to off: nothing reaches a
 * phone until an operator turns the integration on and configures a private gateway.
 */
export interface SmsGatewayConfig {
  enabled: boolean;
  privateModeEnabled: boolean;
  cloudModeEnabled: boolean;
  backgroundDispatchEnabled: boolean;
  incomingSyncEnabled: boolean;
  agentDispatchEnabled: boolean;
  externalFallbackEnabled: boolean;
  /** Base URL of the private server's third-party API, e.g. https://sms.example.com/api/3rdparty/v1 */
  privateBaseUrl: string | null;
  /** Server URL the phone types into "Private server" (the server root API path). */
  privateServerUrl: string | null;
  /** GATEWAY__PRIVATE_TOKEN of the private server. Server-side only. */
  privateRegistrationToken: string | null;
  /** Public HTTPS origin of this API, used to build webhook URLs. */
  publicApiUrl: string | null;
  /** Extra hostnames allowed for custom gateway URLs (SSRF allowlist). */
  allowedGatewayHosts: string[];
  /** Key material for gateway credential envelopes. */
  credentialKey: string | null;
  cloudBaseUrl: string;
  dispatchIntervalMs: number;
}

export function readSmsGatewayConfig(
  environment: NodeJS.ProcessEnv = process.env
): SmsGatewayConfig {
  const flag = (name: string) => /^(1|true|yes|on)$/iu.test(environment[name]?.trim() ?? "");
  const text = (name: string) => {
    const value = environment[name]?.trim() ?? "";
    return value === "" ? null : value;
  };
  const enabled = flag("SMS_GATEWAY_ENABLED");
  const privateBaseUrl = text("SMS_GATEWAY_PRIVATE_BASE_URL");
  return {
    enabled,
    privateModeEnabled: enabled && flag("SMS_GATEWAY_PRIVATE_MODE_ENABLED"),
    cloudModeEnabled: enabled && flag("SMS_GATEWAY_CLOUD_MODE_ENABLED"),
    backgroundDispatchEnabled: enabled && flag("SMS_BACKGROUND_DISPATCH_ENABLED"),
    incomingSyncEnabled: enabled && flag("SMS_INCOMING_SYNC_ENABLED"),
    agentDispatchEnabled: enabled && flag("SMS_AGENT_DISPATCH_ENABLED"),
    // The manual composer handoff stays available unless an operator turns it off explicitly.
    externalFallbackEnabled: environment.SMS_EXTERNAL_FALLBACK_ENABLED?.trim() !== "false",
    privateBaseUrl,
    privateServerUrl:
      text("SMS_GATEWAY_PRIVATE_SERVER_URL") ??
      (privateBaseUrl === null ? null : privateBaseUrl.replace(/\/3rdparty\/v1\/?$/u, "")),
    privateRegistrationToken: text("SMS_GATEWAY_PRIVATE_TOKEN"),
    publicApiUrl: text("SMS_GATEWAY_PUBLIC_API_URL") ?? text("API_PUBLIC_URL"),
    allowedGatewayHosts: (text("SMS_GATEWAY_ALLOWED_HOSTS") ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host !== ""),
    credentialKey:
      text("SMS_GATEWAY_CREDENTIAL_KEY") ??
      text("AUTH_TOKEN_ENCRYPTION_KEY") ??
      text("OAUTH_TOKEN_ENCRYPTION_KEY"),
    cloudBaseUrl: androidSmsGatewayUpstream.cloudBaseUrl,
    dispatchIntervalMs: Math.max(
      500,
      Number.parseInt(environment.SMS_GATEWAY_DISPATCH_INTERVAL_MS ?? "", 10) || 2_000
    )
  };
}

export function disabledSmsGatewayConfig(): SmsGatewayConfig {
  return readSmsGatewayConfig({});
}
