import { createHash, randomBytes } from "node:crypto";
import {
  decryptSecretEnvelope,
  deriveSecretEnvelopeKey,
  encryptSecretEnvelope
} from "../../cp2/secret-box.js";
import type { SmsGatewaySecretBundle } from "./records.js";

/**
 * Encrypts gateway credentials and queued message text at rest (AES-256-GCM, cp2/secret-box.ts).
 * Separate derived keys for credentials and payloads; neither ever leaves the API process.
 */
export class SmsGatewayVault {
  private readonly credentialKey: Buffer;
  private readonly payloadKey: Buffer;

  constructor(secret: string | null, production = process.env.NODE_ENV === "production") {
    if ((secret === null || secret.length < 32) && production) {
      throw new SmsVaultUnavailableError();
    }
    const source =
      secret !== null && secret.length >= 32 ? secret : "grogoni-local-sms-gateway-key";
    this.credentialKey = deriveSecretEnvelopeKey(`${source}:sms-gateway:credentials:v1`);
    this.payloadKey = deriveSecretEnvelopeKey(`${source}:sms-gateway:payload:v1`);
  }

  sealCredentials(bundle: SmsGatewaySecretBundle): string {
    return encryptSecretEnvelope(JSON.stringify(bundle), this.credentialKey);
  }

  openCredentials(envelope: string): SmsGatewaySecretBundle {
    return JSON.parse(
      decryptSecretEnvelope(envelope, this.credentialKey)
    ) as SmsGatewaySecretBundle;
  }

  sealPayload(text: string): string {
    return encryptSecretEnvelope(text, this.payloadKey);
  }

  openPayload(envelope: string): string {
    return decryptSecretEnvelope(envelope, this.payloadKey);
  }
}

export class SmsVaultUnavailableError extends Error {
  constructor() {
    super("SMS gateway credential storage is not configured.");
    this.name = "SmsVaultUnavailableError";
  }
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
