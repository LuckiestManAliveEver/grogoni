/**
 * Live host (docs/commerce/live-host.md): an AI video host who sells a shop's products live on its
 * storefront and answers buyers' typed questions on camera. Adapted from sudhir-b/unperfect (MIT).
 *
 * The host is a fal MiniMax Director real-time session driven from one photo the shop owner
 * uploads; a showrunner model writes each next few seconds of what the host says and does.
 */

export type LiveHostPronoun = "she" | "he" | "they";

/** The owner's host, stored on the shop's presence record. */
export interface LiveHostProfile {
  /** What the host is called on camera ("Amina"). */
  name: string;
  pronoun: LiveHostPronoun;
  /**
   * What the photo shows, for the video model: the person, their clothes and the setting
   * ("A woman in her thirties in a green kitenge top, behind a wooden counter of fresh fruit").
   */
  look: string;
  /** Facts about the shop the host may say: delivery, opening hours, freshness, guarantees. */
  shopNotes: string;
  /** The uploaded host photo; null until the owner uploads one. The host is offered only with one. */
  photoMediaId: string | null;
}

export const liveHostLimits = {
  nameMaxChars: 40,
  lookMaxChars: 400,
  shopNotesMaxChars: 600,
  /** Base64 of a photo up to this many bytes. */
  photoMaxBytes: 2_000_000,
  /** A viewer's question, as typed. */
  questionMaxChars: 140,
  /** Products the host may sell in one visit (one stream each in the feed). */
  productsPerTicket: 8
} as const;

export const liveHostPhotoContentTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type LiveHostPhotoContentType = (typeof liveHostPhotoContentTypes)[number];

/** GET /businesses/:businessId/live-host (owner). */
export interface LiveHostSettingsResponse {
  /** Whether this platform has live hosts turned on (LIVE_HOST_ENABLED and its keys). */
  platformEnabled: boolean;
  profile: LiveHostProfile | null;
  /** Where the uploaded photo is served, when there is one. */
  photoUrl: string | null;
}

/** PUT /businesses/:businessId/live-host (owner). null profile removes the host. */
export interface LiveHostSettingsInput {
  profile: {
    name: string;
    pronoun: LiveHostPronoun;
    look: string;
    shopNotes: string;
  } | null;
  /** A new photo; absent keeps the current one. */
  photo?: { contentType: LiveHostPhotoContentType; contentBase64: string };
}

/** On GET /public/storefronts/:agentId when the shop has a live host and the platform offers it. */
export interface PublicLiveHostSummary {
  hostName: string;
}

/** One product the host sells, as the server put it in the signed ticket. */
export interface LiveHostProduct {
  id: string;
  name: string;
  unit: string;
  sellingPrice: number | null;
  image: string | null;
}

export interface LiveHostScenario {
  shopName: string;
  host: { name: string; pronoun: LiveHostPronoun; look: string };
  shopNotes: string;
  products: LiveHostProduct[];
  /** Absolute path, on this API, of the host photo (the video model fetches it). */
  photoPath: string;
}

/** POST /public/storefronts/:agentId/live-host with { capabilityToken }. */
export interface LiveHostTicketResponse {
  /** Opaque and signed: sent with every showrunner and video-handshake call. */
  ticket: string;
  expiresAt: string;
  scenario: LiveHostScenario;
  /** Video settings chosen by the platform. */
  video: { resolution: "480p" | "768p" | "1080p"; maxSeconds: number };
  /** Each product's first clip, sent with the session's configuration, by product id. */
  openings: Record<string, { action: string; line: string; prompt: string }>;
}

export interface LiveHostChip {
  label: string;
  kind: "question" | "action";
}

/** One clip in the showrunner's memory, oldest first. */
export interface LiveHostClip {
  line: string;
  move: string | null;
  action: string;
}

/** POST /public/live-host/beat */
export interface LiveHostBeatRequest {
  ticket: string;
  productId: string;
  history: LiveHostClip[];
  question: string | null;
  seconds: number;
  typing: boolean;
  answeredDraft: string | null;
}

export interface LiveHostBeatResponse {
  clear?: boolean;
  covered?: boolean;
  move: string | null;
  action: string;
  line: string;
  chips: LiveHostChip[];
  /** The full Director prompt for this clip. */
  prompt: string;
  ms: number;
}

/** POST /public/live-host/fal: one fal WMA handshake call, wrapped so it needs no extra headers. */
export interface LiveHostFalRequest {
  ticket: string;
  path: "/ice" | "/session" | "/session/heartbeat";
  method: "GET" | "POST";
  body: string | null;
}

export const liveHostBeatPath = "/public/live-host/beat";
export const liveHostFalPath = "/public/live-host/fal";
export const liveHostDirectorAppId = "minimax/h3-max/director";
