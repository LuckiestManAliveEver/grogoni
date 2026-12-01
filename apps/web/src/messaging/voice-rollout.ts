import { useEffect, useState } from "react";
import { ApiRequestError, readAccountEpoch } from "../lib/api";
import { postVoice, type VoicePost } from "./voice-speech";

/**
 * Whether this account is offered voice calls: POST /v1/voice/status, decided on the server by
 * VOICE_CALL_ROLLOUT / VOICE_CALL_ACCOUNTS (services/api/src/cp2/voice/voice-rollout.ts), so a
 * staged rollout or a kill switch needs no app release. Asked once per signed-in account (cached
 * by the account epoch, so another account on the same device never inherits the answer).
 *
 * Optimistic: until the server says no, calls are offered, as before rollout control existed. An
 * older server without the route (404) keeps offering them; a failed request is asked again next
 * time rather than remembered.
 */
let cached: { epoch: string; offered: Promise<boolean> } | null = null;

export function voiceCallsOffered(post: VoicePost = postVoice): Promise<boolean> {
  const epoch = readAccountEpoch();
  if (cached?.epoch === epoch) return cached.offered;
  const offered = post<{ calls?: unknown }>("/v1/voice/status", {}, { timeoutMs: 10_000 }).then(
    (status) => status?.calls !== false,
    (error: unknown) => {
      if (cached?.epoch === epoch && cached.offered === offered && !isMissingRoute(error))
        cached = null;
      return true;
    }
  );
  cached = { epoch, offered };
  return offered;
}

const isMissingRoute = (error: unknown) => error instanceof ApiRequestError && error.status === 404;

/** Test seam. */
export function resetVoiceCallsOffered(): void {
  cached = null;
}

/** React: true until the server says this account is not offered calls. */
export function useVoiceCallsOffered(): boolean {
  const [offered, setOffered] = useState(true);
  useEffect(() => {
    let live = true;
    void voiceCallsOffered().then((value) => {
      if (live) setOffered(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return offered;
}
