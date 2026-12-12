import { createFalClient, type ManagedRealtimeSession } from "@fal-ai/client";
import { wma, type WmaRealtimeSession } from "@fal-ai/client/realtime";
import {
  liveHostBeatPath,
  liveHostDirectorAppId,
  liveHostFalPath,
  liveHostLimits,
  type LiveHostBeatResponse,
  type LiveHostChip,
  type LiveHostProduct,
  type LiveHostTicketResponse
} from "@grogoni/shared-types";
import { apiUrl } from "./live-stream-url";

export { apiUrl };

/*
 * One AI host selling one product live: a fal MiniMax Director session plus the showrunner on our
 * API that writes each next clip. Adapted from sudhir-b/unperfect's src/lib/live-stream.ts
 * (MIT, Copyright (c) 2026 Sudhir Balaji); the timing rules and measurements behind them are that
 * project's docs/notes.md.
 */

export type StreamStatus = "idle" | "connecting" | "live" | "ended" | "error";
export type ShownChip = LiveHostChip & { id: string };
export type Bubble = { id: number; text: string };

type Beat = {
  line: string;
  move: string | null;
  action: string;
  chips: LiveHostChip[];
  prompt: string;
  question: string | null;
  askedAt: number | null;
  typing?: boolean;
  clear?: boolean;
  covered?: boolean;
  bubble?: number;
};
type SentBeat = Beat & { version: number; heard: boolean };

// A chip is up from this long before its line plays (the line opens by saying it, so a tap gets
// the host saying it back within this time) until shortly after the line starts.
const CHIP_LEAD_MS = 4000;
const CHIP_AFTER_MS = 1000;
// How long a viewer's question stays up once the line answering it has started.
const BUBBLE_AFTER_MS = 4000;
const fatalCodes = new Set([
  "configuration_timeout",
  "initialization_timeout",
  "invalid_input",
  "balance_unavailable",
  "content_policy",
  "generation_timeout",
  "generation_failed",
  "invalid_initial_image"
]);

/**
 * The fal client sends its WMA handshake (ICE servers, session offer, heartbeats) through this
 * fetch: each call goes to our API wrapped in a JSON body with the ticket, and the API adds the fal
 * key. No custom headers, so it rides every proxy between the browser and the API unchanged.
 */
function falFetchThrough(ticket: () => string): typeof fetch {
  return async (input, init) => {
    const target = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    );
    const body = typeof init?.body === "string" ? init.body : null;
    return fetch(apiUrl(liveHostFalPath), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ticket: ticket(),
        path: target.pathname,
        method: (init?.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET",
        body
      }),
      ...(init?.signal ? { signal: init.signal } : {})
    });
  };
}

export class LiveStream {
  rev = 0;
  status: StreamStatus = "idle";
  stream: MediaStream | null = null;
  chips: ShownChip[] = [];
  bubbles: Bubble[] = [];
  error: string | null = null;
  // Why the last session ended. Only "away" (scrolled off or tab hidden) may restart without a tap.
  endReason: string | null = null;

  private readonly fal;
  private session: ManagedRealtimeSession<WmaRealtimeSession> | null = null;
  private run = 0;
  private version = 1;
  private sent = new Map<number, SentBeat>();
  private nextBeat: Beat | null = null;
  private prefetching = false;
  // The line sent that Director has not yet taken for a chunk; at most one at a time (see trySend).
  private waiting: number | null = 1;
  private configured = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private bubbleId = 0;
  private chipsShownFor = new Set<number>();
  private playbackSeconds = 8.5;
  // Answer-while-typing (see draft()): the viewer's text so far, the last draft answer sent, the
  // one being written, and a count of sends so a draft answer written before a send isn't sent after it.
  private draftText = "";
  private pre: { draft: string; version: number } | null = null;
  private preFetch: { draft: string; beat: Promise<Beat | null> } | null = null;
  private asks = 0;

  constructor(
    readonly product: LiveHostProduct,
    private readonly ticket: () => LiveHostTicketResponse
  ) {
    this.fal = createFalClient({
      fetch: falFetchThrough(() => this.ticket().ticket),
      suppressLocalCredentialsWarning: true
    });
    this.reset();
  }

  private get opening() {
    return this.ticket().openings[this.product.id] ?? { action: "", line: "", prompt: "" };
  }

  // Everything that belongs to one Director session, so a restarted stream configures afresh.
  private reset() {
    const opening = this.opening;
    this.version = 1;
    this.sent = new Map([
      [
        1,
        {
          version: 1,
          line: opening.line,
          move: "opening",
          action: opening.action,
          chips: [],
          prompt: "",
          question: null,
          askedAt: null,
          heard: false
        }
      ]
    ]);
    this.chipsShownFor = new Set();
    this.nextBeat = null;
    this.prefetching = false;
    this.waiting = 1; // the opening, sent with configure
    this.draftText = "";
    this.pre = null;
    this.preFetch = null;
    this.configured = false;
    this.bubbles = [];
    this.error = null;
    this.chips = [];
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private emit() {
    this.rev++;
    this.listeners.forEach((fn) => fn());
  }
  private later(fn: () => void, ms: number) {
    const t = setTimeout(
      () => {
        this.timers.delete(t);
        fn();
      },
      Math.max(0, ms)
    );
    this.timers.add(t);
  }

  start() {
    if (this.status === "connecting" || this.status === "live") return;
    this.reset();
    this.status = "connecting";
    this.emit();
    const ticket = this.ticket();
    const opening = this.opening;
    const run = ++this.run;
    const mine = () => run === this.run && this.session !== null;
    this.session = this.fal.realtime.open(wma(liveHostDirectorAppId), {
      receive: ["video", "audio"],
      onState: (state) => {
        if (!mine()) return;
        if (state === "live" && !this.configured) {
          this.configured = true;
          this.session?.send({
            type: "configure",
            protocol_version: 1,
            prompt_version: 1,
            prompt: opening.prompt,
            image_url: apiUrl(ticket.scenario.photoPath),
            resolution: ticket.video.resolution,
            aspect_ratio: "9:16",
            memory: 2
          });
          this.later(() => this.stop("time limit"), ticket.video.maxSeconds * 1000);
        }
        if ((state === "failed" || state === "closed") && this.status !== "ended")
          this.fail(`connection ${state}`);
      },
      onMedia: (stream) => {
        if (!mine()) return;
        this.stream = stream;
        this.emit();
      },
      onData: (raw) => {
        if (mine()) this.onData(raw);
      },
      onError: (e) => {
        if (mine()) this.fail(e instanceof Error ? e.message : String(e));
      }
    });
    void this.prefetch();
  }

  get canAutoStart() {
    return this.status === "idle" || (this.status === "ended" && this.endReason === "away");
  }

  stop(reason = "stopped") {
    if (this.status === "ended" || this.status === "idle") return;
    try {
      this.session?.send({ type: "stop" });
    } catch {
      /* already closing */
    }
    const session = this.session;
    this.session = null;
    setTimeout(() => void Promise.resolve(session?.close()).catch(() => undefined), 500);
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.status = "ended";
    this.endReason = reason;
    this.error =
      reason === "stopped" || reason === "away" || reason === "time limit" ? null : reason;
    this.emit();
  }

  private fail(message: string) {
    if (this.status === "ended" || this.status === "error" || this.status === "idle") return;
    this.stop(message);
    this.status = "error";
    this.emit();
  }

  ask(text: string, chip?: ShownChip) {
    const question = text.trim().slice(0, liveHostLimits.questionMaxChars);
    if (!question || this.status !== "live") return;
    const id = ++this.bubbleId;
    this.bubbles = [...this.bubbles, { id, text: question }].slice(-2);
    if (chip) this.chips = this.chips.filter((c) => c.id !== chip.id);
    // The question stays up until the host says the answer (see onChunk), or this long at most.
    this.later(() => this.dropBubble(id), 30000);
    this.emit();
    if (chip) return; // the line that opens by saying it is about to play
    this.asks++;
    this.draft("");
    void this.answer(question, id);
  }

  private dropBubble(id: number) {
    if (!this.bubbles.some((b) => b.id === id)) return;
    this.bubbles = this.bubbles.filter((b) => b.id !== id);
    this.emit();
  }

  // A question's bubble goes a few seconds after the line answering it starts.
  private attachBubble(beat: SentBeat, id: number) {
    if (beat.heard) this.later(() => this.dropBubble(id), BUBBLE_AFTER_MS);
    else beat.bubble = id;
  }

  // Answer while the viewer types. Director only takes a new line as it starts a chunk, and a line
  // sent just after that waits a whole chunk; so the text typed so far is answered as it grows, one
  // draft at a time, which can catch Director's next take before the viewer presses send.
  draft(text: string) {
    this.draftText = text.trim().slice(0, liveHostLimits.questionMaxChars);
    void this.preAnswer();
  }

  // Once Director has taken a draft answer it will be said, so no other draft answer may follow it.
  private draftTaken() {
    return this.pre !== null && this.waiting !== this.pre.version;
  }

  private async preAnswer() {
    const draft = this.draftText;
    if (
      !draft ||
      this.preFetch ||
      draft === this.pre?.draft ||
      this.status !== "live" ||
      this.draftTaken()
    )
      return;
    const asks = this.asks;
    const pending = this.fetchBeat(draft, { typing: true });
    this.preFetch = { draft, beat: pending };
    const beat = await pending;
    this.preFetch = null;
    if (!beat || asks !== this.asks || this.status !== "live" || this.draftTaken()) return;
    if (beat.clear !== false) {
      this.sendAnswer(beat, null);
      this.pre = { draft, version: this.version };
    }
    void this.preAnswer(); // the newest text, if they kept typing meanwhile
  }

  // Clips in the order Director will play them, for the showrunner's memory.
  private history() {
    return [...this.sent.values()]
      .sort((a, b) => a.version - b.version)
      .map((b) => ({ line: b.line, move: b.move, action: b.action }));
  }

  private async fetchBeat(
    question: string | null,
    extra: { typing?: boolean; answeredDraft?: string | null } = {}
  ): Promise<Beat | null> {
    const run = this.run;
    try {
      const res = await fetch(apiUrl(liveHostBeatPath), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ticket: this.ticket().ticket,
          productId: this.product.id,
          history: this.history(),
          question,
          seconds: this.playbackSeconds,
          typing: !!extra.typing,
          answeredDraft: extra.answeredDraft ?? null
        })
      });
      const beat = (await res.json()) as LiveHostBeatResponse & { message?: string };
      if (!res.ok) throw new Error(beat.message ?? "showrunner failed");
      if (run !== this.run || !this.session) return null;
      return {
        line: beat.line,
        move: beat.move ?? null,
        action: beat.action,
        chips: beat.chips ?? [],
        prompt: beat.prompt,
        question,
        askedAt: null,
        typing: !!extra.typing,
        ...(beat.clear === undefined ? {} : { clear: beat.clear }),
        ...(beat.covered === undefined ? {} : { covered: beat.covered })
      };
    } catch (e) {
      console.warn("live host beat failed", e);
      return null;
    }
  }

  private async prefetch() {
    if (this.prefetching || this.nextBeat) return;
    this.prefetching = true;
    const beat = await this.fetchBeat(null);
    this.prefetching = false;
    if (!beat) return;
    this.nextBeat = beat;
    this.trySend();
  }

  private async answer(question: string, bubble: number) {
    const askedAt = performance.now();
    const pre = this.pre;
    this.pre = null;
    // The draft answer already sent is for exactly this question: it stands.
    const sentPre = pre ? this.sent.get(pre.version) : undefined;
    if (pre?.draft === question && sentPre) {
      sentPre.askedAt = askedAt;
      this.attachBubble(sentPre, bubble);
      return;
    }
    // A draft answer Director has taken will be said, so the showrunner answers only what it missed.
    const taken = pre && sentPre && this.waiting !== pre.version ? pre.draft : null;
    // An untaken draft answer is about to be replaced: keep it out of the showrunner's memory.
    if (pre && sentPre && !taken) this.drop(pre.version);
    const writing = this.preFetch?.draft === question ? this.preFetch.beat : null;
    const beat = await (writing ?? this.fetchBeat(question, { answeredDraft: taken }));
    if (!beat || this.status !== "live") return;
    // Answered already by the draft answer Director took: nothing more to say.
    if (beat.covered && sentPre) {
      sentPre.askedAt = askedAt;
      this.attachBubble(sentPre, bubble);
      return;
    }
    this.sendAnswer({ ...beat, question, typing: false, bubble }, askedAt);
  }

  // Questions jump the queue: Director keeps only the newest waiting prompt, so an answer replaces
  // the line waiting for the next chunk, and that line is never said.
  private sendAnswer(beat: Beat, askedAt: number | null) {
    if (this.waiting !== null && this.waiting !== 1) this.drop(this.waiting);
    this.send({ ...beat, askedAt });
    if (this.nextBeat) {
      this.nextBeat = null; // written before the question; write a fresh one that knows the answer
      void this.prefetch();
    }
  }

  private send(beat: Beat) {
    if (!this.session) return;
    const version = ++this.version;
    this.sent.set(version, { ...beat, version, heard: false });
    this.waiting = version;
    this.session.send({
      type: "prompt",
      prompt_version: version,
      prompt: beat.prompt,
      replan: true
    });
  }

  // Director takes the newest waiting prompt each time it starts a chunk and says so with
  // prompt_applied; a newer prompt replaces one still waiting. So exactly one line waits at a time.
  private trySend() {
    if (this.waiting !== null || !this.nextBeat || !this.session) return;
    const beat = this.nextBeat;
    this.nextBeat = null;
    this.send(beat);
    void this.prefetch();
  }

  private onData(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (msg.type) {
      case "configured":
        if (typeof msg.chunk_duration === "number")
          this.playbackSeconds = Math.max(3, msg.chunk_duration - 39 / 24);
        break;
      case "prompt_applied": {
        const version = Number(msg.prompt_version);
        if (this.waiting !== null && version >= this.waiting) this.waiting = null;
        this.trySend();
        break;
      }
      case "prompt_rejected": {
        const version = Number(msg.prompt_version);
        if (version === this.waiting) {
          this.waiting = null;
          this.drop(version);
        }
        this.trySend();
        break;
      }
      case "chunk":
        this.onChunk(msg);
        break;
      case "stream_exhausted":
        this.stop("stream ended");
        return;
      case "error":
        if (fatalCodes.has(String(msg.code))) {
          this.fail(
            String(msg.code) === "content_policy"
              ? "The host had to stop."
              : "The host couldn't continue."
          );
          return;
        }
        console.warn("director error", msg);
        break;
    }
    this.emit();
  }

  private onChunk(msg: Record<string, unknown>) {
    const version = Number(msg.prompt_version);
    const bufferMs = Number(msg.buffer_depth_seconds ?? 0) * 1000;
    const playbackMs = Number(msg.playback_seconds ?? this.playbackSeconds) * 1000;
    if (this.status === "connecting") {
      this.status = "live";
      this.emit();
    }

    // Lines Director skipped never get said; drop them from the showrunner's memory.
    this.sent.forEach((b) => {
      if (b.version < version && !b.heard) this.drop(b.version);
    });
    const beat = this.sent.get(version);
    const firstTime = !!beat && !beat.heard;
    if (beat && firstTime) beat.heard = true;
    // This line has started: its chip has been said aloud, so it goes shortly.
    if (beat && firstTime) this.later(() => this.hideChips(version), bufferMs + CHIP_AFTER_MS);
    if (beat && firstTime && beat.bubble !== undefined) {
      const id = beat.bubble;
      this.later(() => this.dropBubble(id), bufferMs + BUBBLE_AFTER_MS);
    }
    // The next line plays when this chunk ends: put its chip up just before.
    const next = [...this.sent.values()]
      .filter((b) => b.version > version && !b.heard)
      .sort((a, b) => a.version - b.version)[0];
    if (next && next.chips.length && !this.chipsShownFor.has(next.version)) {
      this.chipsShownFor.add(next.version);
      this.later(
        () => this.showChips(next.version),
        Math.max(0, bufferMs + playbackMs - CHIP_LEAD_MS)
      );
    }

    void this.prefetch();
  }

  private showChips(version: number) {
    const beat = this.sent.get(version);
    if (!beat || beat.heard) return;
    this.chips = beat.chips.map((c, i) => ({ ...c, id: `v${version}-${i}` }));
    this.emit();
  }

  private hideChips(version: number) {
    this.chips = this.chips.filter((c) => !c.id.startsWith(`v${version}-`));
    this.emit();
  }

  // A line that will never play: forget it, and take down its chip if it is up.
  private drop(version: number) {
    this.sent.delete(version);
    this.hideChips(version);
  }
}
