import type { FastifyInstance, FastifyReply } from "fastify";
import {
  liveHostBeatPath,
  liveHostDirectorAppId,
  liveHostFalPath,
  liveHostLimits,
  type LiveHostBeatResponse,
  type LiveHostClip
} from "@grogoni/shared-types";
import { Cp2Error } from "../cp2/cp2-error.js";
import { sendCp2Error } from "../cp2/route-helpers.js";
import { createVoiceRateLimiter } from "../cp2/voice/voice-routes.js";
import { ModelRuntimeError } from "../inference/model-runtime.js";
import type { LiveHostConfiguration } from "./config.js";
import {
  directorPrompt,
  parseShowrunnerReply,
  showrunnerPrompt,
  type ShowrunnerInput
} from "./prompts.js";
import { verifyLiveHostTicket, type LiveHostTicketClaims } from "./ticket.js";

/** Matches the two routes, for the Edge API's no-database dispatch (edge-domain-routes.ts). */
export const liveHostPathPattern = /^\/public\/live-host\/(?:beat|fal)$/u;

const falOrigin = "https://wma.fal.run";
const falPaths = new Set(["/ice", "/session", "/session/heartbeat"]);

export interface LiveHostLimits {
  /** Showrunner calls per capability. */
  beat: (key: string) => boolean;
  /** New video sessions per capability: each one bills at least a minute. */
  session: (key: string) => boolean;
  /** Heartbeats and ICE lookups per capability. */
  keepalive: (key: string) => boolean;
}

export function defaultLiveHostLimits(): LiveHostLimits {
  return {
    // A host writes a clip about every 8.5 s, and answers drafts while a viewer types; the feed
    // keeps the next host warm too.
    beat: createVoiceRateLimiter({ max: 60, windowMs: 60_000 }),
    // A swipe through a shop's feed starts one session per product, at least a minute each.
    session: createVoiceRateLimiter({ max: 10, windowMs: 10 * 60_000 }),
    keepalive: createVoiceRateLimiter({ max: 240, windowMs: 60_000 })
  };
}

type Trace = (level: "info" | "warn", line: Record<string, unknown>) => void;

/**
 * POST /public/live-host/beat and POST /public/live-host/fal, for storefront visitors holding a
 * live host ticket (POST /public/storefronts/:agentId/live-host). Neither reads the database: the
 * ticket carries the signed scenario, so on the Edge API they ride the speech path, which holds no
 * connection while the model or fal answers. Rate limits count per storefront capability, in this
 * process (as guest voice does).
 */
export function registerLiveHostRoutes(
  app: FastifyInstance,
  options: {
    configuration: () => LiveHostConfiguration;
    limits?: LiveHostLimits;
    request?: typeof fetch;
    trace?: Trace;
    now?: () => number;
  }
): void {
  const limits = options.limits ?? defaultLiveHostLimits();
  const request = options.request ?? fetch;
  const now = options.now ?? Date.now;
  const trace: Trace =
    options.trace ??
    ((level, line) => (level === "warn" ? console.warn : console.log)(JSON.stringify(line)));

  const admit = (
    body: unknown
  ): { configuration: LiveHostConfiguration; claims: LiveHostTicketClaims } => {
    const configuration = options.configuration();
    if (!configuration.enabled)
      throw new Cp2Error(
        503,
        "live_host_unavailable",
        "Live hosts are not available right now.",
        false
      );
    const claims = verifyLiveHostTicket(
      configuration.ticketKey,
      (body as { ticket?: unknown } | null)?.ticket,
      now()
    );
    if (claims === null)
      throw new Cp2Error(
        401,
        "live_host_ticket_invalid",
        "This live session has expired. Open it again.",
        false
      );
    return { configuration, claims };
  };
  const limited = () =>
    new Cp2Error(
      429,
      "live_host_rate_limited",
      "Too many live host requests. Wait a minute and try again.",
      true
    );

  app.post(liveHostBeatPath, { bodyLimit: 64_000 }, async (incoming, reply: FastifyReply) => {
    const started = now();
    try {
      const { configuration, claims } = admit(incoming.body);
      if (!limits.beat(claims.capabilityId)) throw limited();
      const body = incoming.body as Record<string, unknown>;
      const product = claims.scenario.products.find((candidate) => candidate.id === body.productId);
      if (!product)
        throw new Cp2Error(
          400,
          "live_host_product_invalid",
          "That product is not in this live session.",
          false
        );
      const question = body.question ?? null;
      if (
        question !== null &&
        (typeof question !== "string" || question.length > liveHostLimits.questionMaxChars)
      )
        throw new Cp2Error(
          400,
          "live_host_question_invalid",
          "Questions are up to 140 characters.",
          false
        );
      const answeredDraft = body.answeredDraft ?? null;
      if (
        answeredDraft !== null &&
        (typeof answeredDraft !== "string" ||
          answeredDraft.length > liveHostLimits.questionMaxChars)
      )
        throw new Cp2Error(
          400,
          "live_host_question_invalid",
          "Questions are up to 140 characters.",
          false
        );
      const seconds = Number(body.seconds);
      const history: LiveHostClip[] = (Array.isArray(body.history) ? body.history : [])
        .slice(-12)
        .filter(
          (clip): clip is Record<string, unknown> =>
            !!clip &&
            typeof clip === "object" &&
            typeof (clip as { line?: unknown }).line === "string"
        )
        .map((clip) => ({
          line: String(clip.line).slice(0, 600),
          move: typeof clip.move === "string" ? clip.move.slice(0, 40) : null,
          action: typeof clip.action === "string" ? clip.action.slice(0, 300) : ""
        }));
      const input: ShowrunnerInput = {
        scenario: claims.scenario,
        product,
        history,
        question: typeof question === "string" && question.trim() ? question.trim() : null,
        seconds: Number.isFinite(seconds) ? Math.min(15, Math.max(3, seconds)) : 8.5,
        typing: body.typing === true,
        answeredDraft:
          typeof answeredDraft === "string" && answeredDraft.trim() ? answeredDraft.trim() : null
      };
      // A viewer is waiting on an answer; background clips are written a clip ahead.
      const complete = input.question ? configuration.answer : configuration.background;
      if (!complete)
        throw new Cp2Error(
          503,
          "live_host_unavailable",
          "Live hosts are not available right now.",
          false
        );
      const prompt = showrunnerPrompt(input);
      const result = await complete({
        system: prompt.system,
        user: prompt.user,
        maxOutputTokens: 600,
        timeoutMs: input.question ? 8_000 : 15_000
      });
      const clip = parseShowrunnerReply(result.text, input);
      if (!clip)
        throw new Cp2Error(
          502,
          "live_host_showrunner_failed",
          "The host lost their train of thought.",
          true
        );
      const response: LiveHostBeatResponse = {
        ...clip,
        prompt: directorPrompt(claims.scenario, clip.action, clip.line),
        ms: now() - started
      };
      trace("info", {
        event: "live_host.beat",
        answer: input.question !== null,
        typing: input.typing,
        model: result.modelId,
        latencyMs: result.latencyMs
      });
      reply.header("cache-control", "no-store");
      return response;
    } catch (error) {
      if (error instanceof ModelRuntimeError) {
        trace("warn", { event: "live_host.beat_failed", code: error.code });
        return sendCp2Error(
          reply,
          new Cp2Error(
            502,
            "live_host_showrunner_failed",
            "The host lost their train of thought.",
            error.retryable
          )
        );
      }
      return sendCp2Error(reply, error);
    }
  });

  app.post(liveHostFalPath, { bodyLimit: 96_000 }, async (incoming, reply: FastifyReply) => {
    try {
      const { configuration, claims } = admit(incoming.body);
      const body = incoming.body as Record<string, unknown>;
      const path = typeof body.path === "string" ? body.path : "";
      const method = body.method === "GET" ? "GET" : "POST";
      if (!falPaths.has(path))
        throw new Cp2Error(
          403,
          "live_host_target_invalid",
          "That video call is not allowed.",
          false
        );
      const forwarded = typeof body.body === "string" ? body.body : null;
      if (forwarded !== null && forwarded.length > 80_000)
        throw new Cp2Error(413, "live_host_target_invalid", "That video call is too large.", false);
      if (path === "/session") {
        // Only Director sessions: nothing else may spend against the fal key.
        let appId: unknown = null;
        try {
          appId = (JSON.parse(forwarded ?? "null") as { app_id?: unknown } | null)?.app_id;
        } catch {
          appId = null;
        }
        if (appId !== liveHostDirectorAppId)
          throw new Cp2Error(
            403,
            "live_host_target_invalid",
            "That video app is not allowed.",
            false
          );
        if (!limits.session(claims.capabilityId)) throw limited();
        trace("info", { event: "live_host.session_started", businessId: claims.businessId });
      } else if (!limits.keepalive(claims.capabilityId)) throw limited();
      const upstream = await request(`${falOrigin}${path}`, {
        method,
        redirect: "error",
        headers: {
          authorization: `Key ${configuration.falKey}`,
          ...(method === "POST" ? { "content-type": "application/json" } : {})
        },
        ...(method === "POST" && forwarded !== null ? { body: forwarded } : {}),
        signal: AbortSignal.timeout(110_000)
      }).catch(() => null);
      if (!upstream)
        throw new Cp2Error(
          502,
          "live_host_video_unreachable",
          "Could not reach the video host.",
          true
        );
      const text = await upstream.text();
      reply.header("cache-control", "no-store");
      return reply
        .code(upstream.status)
        .header("content-type", "application/json")
        .send(text.length > 0 ? text : "{}");
    } catch (error) {
      return sendCp2Error(reply, error);
    }
  });
}
