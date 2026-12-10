import {
  liveHostLimits,
  liveHostPhotoContentTypes,
  type LiveHostPhotoContentType,
  type LiveHostProfile,
  type LiveHostSettingsInput
} from "@grogoni/shared-types";
import { Cp2Error } from "../cp2/cp2-error.js";

/** The served path of a shop's host photo, under its public storefront (in the Edge scope). */
export function liveHostPhotoPath(grogoniId: string): string {
  return `/public/storefronts/${encodeURIComponent(grogoniId)}/live-host/photo`;
}

function text(value: unknown, field: string, max: number, required: boolean): string {
  if (typeof value !== "string")
    throw new Cp2Error(400, "live_host_invalid", `${field} is required.`);
  const cleaned = value.replace(/\s+/gu, " ").trim();
  if (required && cleaned.length === 0)
    throw new Cp2Error(400, "live_host_invalid", `${field} is required.`);
  if (cleaned.length > max)
    throw new Cp2Error(400, "live_host_invalid", `${field} must be ${max} characters or fewer.`);
  if (/[<>]/u.test(cleaned) || [...cleaned].some((char) => char.charCodeAt(0) < 0x20))
    throw new Cp2Error(400, "live_host_invalid", `${field} cannot contain < or >.`);
  return cleaned;
}

/** The owner's settings, checked. The photo is checked separately (parseLiveHostPhoto). */
export function parseLiveHostProfileInput(
  input: unknown
): Omit<LiveHostProfile, "photoMediaId"> | null {
  if (input === null) return null;
  if (!input || typeof input !== "object")
    throw new Cp2Error(400, "live_host_invalid", "Send the host's details.");
  const raw = input as Record<string, unknown>;
  if (raw.pronoun !== "she" && raw.pronoun !== "he" && raw.pronoun !== "they")
    throw new Cp2Error(400, "live_host_invalid", "Choose she, he or they.");
  return {
    name: text(raw.name, "Host name", liveHostLimits.nameMaxChars, true),
    pronoun: raw.pronoun,
    look: text(raw.look, "What the photo shows", liveHostLimits.lookMaxChars, true),
    shopNotes: text(raw.shopNotes ?? "", "Shop notes", liveHostLimits.shopNotesMaxChars, false)
  };
}

const magic: Record<LiveHostPhotoContentType, (bytes: Buffer) => boolean> = {
  "image/jpeg": (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  "image/png": (bytes) =>
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (bytes) =>
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
};

export function parseLiveHostPhoto(
  photo: LiveHostSettingsInput["photo"] | undefined
): { contentType: LiveHostPhotoContentType; contentBase64: string; byteLength: number } | null {
  if (photo === undefined) return null;
  if (
    !photo ||
    typeof photo !== "object" ||
    !(liveHostPhotoContentTypes as readonly string[]).includes(photo.contentType) ||
    typeof photo.contentBase64 !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/u.test(photo.contentBase64)
  )
    throw new Cp2Error(
      400,
      "live_host_photo_invalid",
      "Upload the host photo as a JPEG, PNG or WebP image."
    );
  const bytes = Buffer.from(photo.contentBase64, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > liveHostLimits.photoMaxBytes)
    throw new Cp2Error(400, "live_host_photo_invalid", "The host photo must be under 2 MB.");
  if (!magic[photo.contentType](bytes))
    throw new Cp2Error(400, "live_host_photo_invalid", "That file is not the image type it says.");
  return {
    contentType: photo.contentType,
    contentBase64: photo.contentBase64,
    byteLength: bytes.byteLength
  };
}
