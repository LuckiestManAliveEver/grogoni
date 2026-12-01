import type { Dispatch, SetStateAction } from "react";

import type { ChatMessage } from "../app-shell";

/** Ids of the live reply shown while an agent turn streams; replaced when the turn settles. */
export const agentPreviewIdPrefix = "agent-preview-";
import type { AgentTurnCompanion } from "./agent-turn-companion";

/**
 * Wraps one agent turn request with a live preview bubble. The bubble appears only once reply text
 * actually arrives (deterministic turns never flash an empty bubble) and is always removed when the
 * request settles - the validated reply from the turn response takes its place.
 */
export async function withAgentTurnPreview<T>(input: {
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  onStatus?: (status: string) => void;
  run: (headers: Record<string, string>) => Promise<T>;
  /** Joins the first-text timing to the send's own timings (client-timings.ts). */
  clientMessageId?: string;
}): Promise<T> {
  const previewId = `${agentPreviewIdPrefix}${crypto.randomUUID()}`;
  const started = performance.now();
  const turnId = crypto.randomUUID();
  let shown = false;
  let measuredFirstText = false;
  let settled = false;
  let companion: AgentTurnCompanion | null = null;
  // Loaded on demand so the companion (and the on-device engine behind it) stays out of the owner
  // route chunk. Anything published before it connects is buffered server-side for this turn.
  void import("./agent-turn-companion").then(({ startAgentTurnCompanion }) => {
    if (settled) return;
    companion = startAgentTurnCompanion({
      turnId,
      onPreview(text) {
        if (settled) return;
        const body = text.trimStart();
        if (body === "") {
          if (shown) {
            input.setChatMessages((messages) => messages.filter((item) => item.id !== previewId));
            shown = false;
          }
          return;
        }
        if (!shown) {
          if (!measuredFirstText) {
            measuredFirstText = true;
            // Request start to the first streamed reply text on screen (time to first token).
            try {
              performance.measure("agent.turn.first_text_ms", {
                start: started,
                end: performance.now(),
                detail: { clientMessageId: input.clientMessageId }
              });
            } catch {
              // Older browsers without measure options: the timing is optional.
            }
          }
          shown = true;
          input.setChatMessages((messages) => [
            ...messages,
            {
              id: previewId,
              author: "grogoniclaw",
              body,
              createdAt: new Date().toISOString(),
              status: "delivered"
            }
          ]);
          return;
        }
        input.setChatMessages((messages) =>
          messages.map((item) => (item.id === previewId ? { ...item, body } : item))
        );
      },
      onDeviceActivity(activity) {
        if (activity === "generating") input.onStatus?.("On-device model · Generating");
        if (activity === "failed") {
          input.onStatus?.("On-device model could not answer on this device.");
        }
      }
    });
  });
  try {
    return await input.run({ "x-grogoni-turn-id": turnId });
  } finally {
    settled = true;
    (companion as AgentTurnCompanion | null)?.stop();
    input.setChatMessages((messages) => messages.filter((item) => item.id !== previewId));
  }
}
