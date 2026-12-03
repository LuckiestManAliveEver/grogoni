/**
 * Splits production voice call turns into stages from Edge log lines, so "the agent takes a
 * minute" becomes a table of where each second went. Pure: takes parsed log rows, returns turns
 * and a summary. scripts/measure-voice-turns.ts fetches the rows; tests/voice-turn-latency.test.ts
 * pins the joining rules.
 *
 * A turn starts at a `voice.transcribed` line (the server finished transcribing an utterance) and
 * is followed, in time order, by the message it became (`message_accepted`), then either an Edge
 * agent turn (`agent_turn_completed`, agentTurn true) or a daemon task (`user_task_created`,
 * claimed, dispatched, executed), and ends at the first `voice.spoken` (the first reply audio was
 * synthesized). Log lines carry no conversation id on the voice side, so a turn is joined by time
 * order within bounded windows; a stage that is not found within its window is left null rather
 * than borrowed from a later turn.
 */

export interface LogRow {
  /** Milliseconds since the epoch. */
  at: number;
  /** The parsed JSON log line (`event` plus fields), or a request line. */
  event: string;
  fields: Record<string, unknown>;
}

export interface VoiceTurn {
  transcribedAt: number;
  audioSeconds: number | null;
  transcribeServerMs: number | null;
  /** voice.transcribed -> message_accepted logged (client send + server handling). */
  toAcceptedMs: number | null;
  acceptServerMs: number | null;
  /** Time the accepting request waited for locks (edge_request_timing `locks`). */
  acceptLocksMs: number | null;
  path: "agent_turn" | "daemon" | "unknown";
  /** message_accepted -> user_task_created (daemon path: the second request). */
  toTaskMs: number | null;
  /** user_task_created -> first claim of that task (browser or server). */
  toClaimMs: number | null;
  claimedBy: "browser" | "server" | null;
  /** user_task_created -> execution started on the server. */
  toExecuteMs: number | null;
  /** More than one attempt: a lost claim or failure cost a lease. */
  attempts: number;
  runtimeLookupFailed: boolean;
  /** Edge agent turn path: first model text and whole turn. */
  agentFirstTextMs: number | null;
  agentDurationMs: number | null;
  /** Speech synthesis of the first reply audio (the TTS request itself). */
  speakServerMs: number | null;
  speakChars: number | null;
  /** voice.transcribed -> first reply audio synthesized. */
  toFirstAudioMs: number | null;
}

export interface VoiceTurnReport {
  turns: VoiceTurn[];
  /** Client beacons (whole turn as the phone saw it), when present. */
  beacons: Record<string, { count: number; p50: number | null; p90: number | null }>;
  medians: Partial<Record<keyof VoiceTurn, number | null>>;
  /** Requests answered 546 (Supabase worker resource limit), by route. */
  workerLimit: Record<string, number>;
  cpuTimeExceeded: number;
  /** Per-task status reads (GET /v1/daemon/tasks/:id): a poll storm shows up here. */
  taskReads: number;
}

/** Windows (ms) inside which the next stage must appear to belong to this turn. */
export const stageWindowMs = {
  accepted: 60_000,
  task: 30_000,
  claim: 180_000,
  spoken: 180_000
} as const;

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index]!;
}

/** Parses one `locks;dur=5740.8, ...` Server-Timing string into stage durations. */
export function parseServerTiming(value: string): Record<string, number> {
  const stages: Record<string, number> = {};
  for (const part of value.split(",")) {
    const match = /^\s*([\w-]+);dur=([\d.]+)/u.exec(part);
    if (match) stages[match[1]!] = Number(match[2]);
  }
  return stages;
}

function daemonType(row: LogRow): string | null {
  return row.event === "daemon" ? str(row.fields.type) : null;
}

export function joinVoiceTurns(input: LogRow[]): VoiceTurnReport {
  const rows = [...input].sort((a, b) => a.at - b.at);
  const firstAfter = (from: number, within: number, test: (row: LogRow) => boolean) =>
    rows.find((row) => row.at >= from && row.at - from <= within && test(row)) ?? null;
  const transcriptions = rows.filter((row) => row.event === "voice.transcribed");
  const turns: VoiceTurn[] = [];
  const usedSpoken = new Set<LogRow>();
  for (const [index, start] of transcriptions.entries()) {
    // A stage after the next utterance was transcribed belongs to that utterance, not this one.
    const next = transcriptions[index + 1]?.at ?? Number.POSITIVE_INFINITY;
    const before = (row: LogRow | null) => (row !== null && row.at < next ? row : null);
    const accepted = before(
      firstAfter(start.at, stageWindowMs.accepted, (row) => row.event === "message_accepted")
    );
    const acceptTiming = accepted
      ? rows.find(
          (row) =>
            row.event === "edge_request_timing" &&
            row.fields.method === "POST" &&
            row.fields.route === "/v1/messages" &&
            Math.abs(row.at - accepted.at) <= 50
        )
      : undefined;
    const turn: VoiceTurn = {
      transcribedAt: start.at,
      audioSeconds: num(start.fields.audioSeconds),
      transcribeServerMs: num(start.fields.ms),
      toAcceptedMs: accepted ? accepted.at - start.at : null,
      acceptServerMs: accepted ? num(accepted.fields.serverMs) : null,
      acceptLocksMs:
        acceptTiming && typeof acceptTiming.fields.serverTiming === "string"
          ? (parseServerTiming(acceptTiming.fields.serverTiming).locks ?? null)
          : null,
      path: accepted ? (accepted.fields.agentTurn === true ? "agent_turn" : "daemon") : "unknown",
      toTaskMs: null,
      toClaimMs: null,
      claimedBy: null,
      toExecuteMs: null,
      attempts: 0,
      runtimeLookupFailed: false,
      agentFirstTextMs: null,
      agentDurationMs: null,
      speakServerMs: null,
      speakChars: null,
      toFirstAudioMs: null
    };
    let replyFrom = accepted?.at ?? start.at;
    if (accepted && turn.path === "agent_turn") {
      const conversationId = accepted.fields.conversationId;
      const completed = firstAfter(
        accepted.at,
        stageWindowMs.spoken,
        (row) =>
          row.event === "agent_turn_completed" && row.fields.conversationId === conversationId
      );
      if (completed) {
        turn.agentFirstTextMs = num(completed.fields.firstTextMs);
        turn.agentDurationMs = num(completed.fields.durationMs);
        replyFrom = completed.at;
      }
    } else if (accepted) {
      const created = before(
        firstAfter(
          accepted.at,
          stageWindowMs.task,
          (row) => daemonType(row) === "user_task_created"
        )
      );
      if (created) {
        const taskId = created.fields.taskId;
        turn.toTaskMs = created.at - accepted.at;
        const ofTask = rows.filter((row) => row.event === "daemon" && row.fields.taskId === taskId);
        const claims = ofTask.filter((row) => daemonType(row) === "browser_claimed");
        const dispatched = ofTask.find(
          (row) =>
            daemonType(row) === "chat_reply_dispatched" &&
            row.fields.lane === "server" &&
            row.fields.status !== "queued"
        );
        const firstClaim = claims[0] ?? null;
        if (firstClaim && (!dispatched || firstClaim.at <= dispatched.at)) {
          turn.claimedBy = "browser";
          turn.toClaimMs = firstClaim.at - created.at;
        } else if (dispatched) {
          turn.claimedBy = "server";
          turn.toClaimMs = dispatched.at - created.at - (num(dispatched.fields.durationMs) ?? 0);
        }
        turn.attempts = Math.max(
          1,
          ...claims.map((row) => num(row.fields.attempt) ?? 1),
          claims.length
        );
        turn.runtimeLookupFailed = ofTask.some(
          (row) => daemonType(row) === "conversation_runtime_unavailable"
        );
        const executed = ofTask.filter((row) => daemonType(row) === "browser_server_execute");
        const lastExecute = executed.at(-1) ?? null;
        if (lastExecute) {
          turn.toExecuteMs = lastExecute.at - created.at;
          replyFrom = lastExecute.at;
        } else if (dispatched) replyFrom = dispatched.at;
        else replyFrom = created.at;
      }
    }
    // A reply may be synthesized in several requests, two at once (a short lead and the rest), so
    // the line logged first is not always the lead: the lead is the request that started first
    // (logged time minus its duration). All of this turn's speech lines are its own.
    const speech = rows.filter(
      (row) =>
        row.event === "voice.spoken" &&
        !usedSpoken.has(row) &&
        row.at >= replyFrom &&
        row.at - replyFrom <= stageWindowMs.spoken &&
        row.at < next
    );
    const startOf = (row: LogRow) => row.at - (num(row.fields.ms) ?? 0);
    const spoken = speech.reduce<LogRow | null>(
      (best, row) => (best === null || startOf(row) < startOf(best) ? row : best),
      null
    );
    if (spoken) {
      for (const row of speech) usedSpoken.add(row);
      turn.speakServerMs = num(spoken.fields.ms);
      turn.speakChars = num(spoken.fields.textChars);
      turn.toFirstAudioMs = spoken.at - start.at;
    }
    turns.push(turn);
  }

  const beacons: VoiceTurnReport["beacons"] = {};
  const byName = new Map<string, number[]>();
  for (const row of rows) {
    if (row.event !== "client_timing") continue;
    const name = str(row.fields.name);
    const ms = num(row.fields.ms);
    if (name === null || ms === null || !name.startsWith("voice.")) continue;
    byName.set(name, [...(byName.get(name) ?? []), ms]);
  }
  for (const [name, values] of byName)
    beacons[name] = {
      count: values.length,
      p50: percentile(values, 50),
      p90: percentile(values, 90)
    };

  const medianKeys = [
    "transcribeServerMs",
    "toAcceptedMs",
    "acceptServerMs",
    "acceptLocksMs",
    "toTaskMs",
    "toClaimMs",
    "toExecuteMs",
    "agentFirstTextMs",
    "speakServerMs",
    "toFirstAudioMs"
  ] as const;
  const medians: VoiceTurnReport["medians"] = {};
  for (const key of medianKeys)
    medians[key] = percentile(
      turns.map((turn) => turn[key]).filter((value): value is number => value !== null),
      50
    );

  const workerLimit: Record<string, number> = {};
  let cpuTimeExceeded = 0;
  let taskReads = 0;
  for (const row of rows) {
    if (row.event === "request") {
      const route = str(row.fields.route) ?? "?";
      if (row.fields.status === 546) workerLimit[route] = (workerLimit[route] ?? 0) + 1;
      if (row.fields.method === "GET" && route === "/v1/daemon/tasks/:id") taskReads += 1;
    }
    if (row.event === "cpu_time_exceeded") cpuTimeExceeded += 1;
  }
  return { turns, beacons, medians, workerLimit, cpuTimeExceeded, taskReads };
}

/**
 * A log row's time in ms. The logs endpoint answers microseconds since the epoch, or an ISO time
 * with no zone ("2026-12-03T08:43:02.242000") that is UTC; Date.parse would read that as local.
 */
export function logTimestampMs(value: number | string): number {
  if (typeof value === "number") return Math.floor(value / 1000);
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/u.test(value) ? value : `${value}Z`);
}

/** Route template of a request URL path (ids replaced), for grouping without identifiers. */
export function routeTemplate(path: string): string {
  return path
    .replace(/\?.*$/u, "")
    .replace(/^\/functions\/v1\/api/u, "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, ":id");
}

/**
 * Turns one Supabase log `event_message` into a LogRow: a JSON line (`{"event": ...}`), a request
 * line (`GET | 546 | https://.../v1/daemon/tasks/<id>?...`) or the CPU limit notice. Null for
 * anything else (boot, shutdown, cron lines).
 */
export function parseLogMessage(at: number, message: string): LogRow | null {
  const trimmed = message.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const event = str(parsed.event);
      if (event === null) return null;
      const fields = { ...parsed };
      delete fields.event;
      return { at, event, fields };
    } catch {
      return null;
    }
  }
  const request = /^(GET|POST|PUT|PATCH|DELETE) \| (\d{3}) \| (\S+)/u.exec(trimmed);
  if (request) {
    let path = request[3]!;
    try {
      path = new URL(path).pathname;
    } catch {
      // Already a path.
    }
    return {
      at,
      event: "request",
      fields: { method: request[1], status: Number(request[2]), route: routeTemplate(path) }
    };
  }
  if (/^CPU Time exceeded/u.test(trimmed)) return { at, event: "cpu_time_exceeded", fields: {} };
  return null;
}

const format = (value: number | null) =>
  value === null
    ? "-"
    : value >= 1000
      ? `${(value / 1000).toFixed(1)} s`
      : `${Math.round(value)} ms`;

/** A Markdown table, one row per turn, then the medians and the load signals. */
export function renderVoiceTurnReport(report: VoiceTurnReport): string {
  const header =
    "| at (UTC) | audio | transcribe | -> accepted | accept server (locks) | path | -> task | -> claim | -> execute | attempts | TTS (chars) | -> first audio |";
  const lines = [header, `|${" --- |".repeat(12)}`];
  for (const turn of report.turns)
    lines.push(
      `| ${new Date(turn.transcribedAt).toISOString().slice(5, 19)} | ${
        turn.audioSeconds === null ? "-" : `${turn.audioSeconds} s`
      } | ${format(turn.transcribeServerMs)} | ${format(turn.toAcceptedMs)} | ${format(
        turn.acceptServerMs
      )} (${format(turn.acceptLocksMs)}) | ${turn.path}${
        turn.claimedBy ? `/${turn.claimedBy}` : ""
      } | ${format(turn.toTaskMs)} | ${format(turn.toClaimMs)} | ${format(turn.toExecuteMs)} | ${
        turn.attempts || "-"
      }${turn.runtimeLookupFailed ? " (lookup failed)" : ""} | ${format(turn.speakServerMs)} (${
        turn.speakChars ?? "-"
      }) | ${format(turn.toFirstAudioMs)} |`
    );
  lines.push("", "Medians:");
  for (const [key, value] of Object.entries(report.medians))
    lines.push(`- ${key}: ${format(value ?? null)}`);
  lines.push("", "Client beacons (p50 / p90):");
  for (const [name, beacon] of Object.entries(report.beacons))
    lines.push(`- ${name}: ${format(beacon.p50)} / ${format(beacon.p90)} (n=${beacon.count})`);
  lines.push(
    "",
    `Worker limit (546) by route: ${JSON.stringify(report.workerLimit)}`,
    `CPU time exceeded: ${report.cpuTimeExceeded}`,
    `Per-task status reads (GET /v1/daemon/tasks/:id): ${report.taskReads}`
  );
  return lines.join("\n");
}
