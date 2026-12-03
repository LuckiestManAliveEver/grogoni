import { describe, expect, it } from "vitest";
import {
  joinVoiceTurns,
  logTimestampMs,
  parseLogMessage,
  parseServerTiming,
  percentile,
  renderVoiceTurnReport,
  routeTemplate,
  type LogRow
} from "../scripts/lib/voice-turn-latency.ts";

const t0 = Date.parse("2026-12-03T08:43:02.000Z");
const at = (seconds: number) => t0 + seconds * 1000;
const line = (seconds: number, message: string) => parseLogMessage(at(seconds), message)!;
const json = (seconds: number, value: Record<string, unknown>) =>
  line(seconds, JSON.stringify(value));
const daemon = (seconds: number, type: string, taskId: string, extra = {}) =>
  json(seconds, { event: "daemon", type, taskId, ...extra });

// Shaped like the 2026-12-03 production call (ids synthetic): the first turn's claim answered 546
// after the server committed it, so attempt 2 came a lease later; the third turn waited for locks.
const rows: LogRow[] = [
  json(0, { event: "voice.transcribed", audioSeconds: 4.66, ms: 1070 }),
  json(11.3, { event: "message_accepted", conversationId: "c1", agentTurn: false, serverMs: 639 }),
  daemon(13, "user_task_created", "task-1"),
  daemon(16, "chat_reply_dispatched", "task-1", {
    status: "running",
    lane: "browser",
    durationMs: 38
  }),
  daemon(16.4, "conversation_runtime_unavailable", "task-1", { errorCode: "LOOKUP_FAILED" }),
  line(
    25.5,
    "POST | 546 | https://x.supabase.co/functions/v1/api/v1/daemon/claims?forceFunctionRegion=us-east-1"
  ),
  line(26, "CPU Time exceeded"),
  json(64.6, { event: "voice.transcribed", audioSeconds: 5.88, ms: 776 }),
  json(68.6, { event: "message_accepted", conversationId: "c1", agentTurn: false, serverMs: 623 }),
  daemon(70.6, "user_task_created", "task-2"),
  daemon(72.6, "browser_claimed", "task-2", { attempt: 1 }),
  daemon(77.3, "browser_server_execute", "task-2"),
  daemon(78.6, "browser_claimed", "task-1", { attempt: 2 }),
  daemon(81.4, "browser_server_execute", "task-1"),
  json(88.7, { event: "voice.spoken", textChars: 51, ms: 1904 }),
  json(107.9, { event: "voice.transcribed", audioSeconds: 8.64, ms: 968 }),
  json(121.5, {
    event: "message_accepted",
    conversationId: "c1",
    agentTurn: false,
    serverMs: 6627
  }),
  json(121.5, {
    event: "edge_request_timing",
    method: "POST",
    route: "/v1/messages",
    status: 200,
    serverTiming: "txOpen;dur=130.2, locks;dur=5740.8, load;dur=410.9, total;dur=6627.4"
  }),
  daemon(127.2, "user_task_created", "task-3"),
  daemon(129.2, "browser_claimed", "task-3", { attempt: 1 }),
  daemon(134, "browser_server_execute", "task-3"),
  json(146.5, { event: "voice.spoken", textChars: 156, ms: 7720 }),
  line(
    147,
    "GET | 200 | https://x.supabase.co/functions/v1/api/v1/daemon/tasks/8cff72c7-14aa-4380-8d5f-731ff5e44ea3?forceFunctionRegion=us-east-1"
  ),
  line(
    147.5,
    "GET | 546 | https://x.supabase.co/functions/v1/api/v1/daemon/tasks/302d1659-ad4f-4eef-b1a4-653f97344106"
  ),
  json(150, { event: "client_timing", name: "voice.first_audio_ms", ms: 20976 }),
  json(150, { event: "client_timing", name: "voice.first_audio_ms", ms: 35329 }),
  json(150, { event: "client_timing", name: "message.send.accepted_ms", ms: 1 })
];

describe("voice turn latency report", () => {
  const report = joinVoiceTurns(rows);

  it("splits each daemon turn into its stages", () => {
    expect(report.turns).toHaveLength(3);
    const third = report.turns[2]!;
    expect(third).toMatchObject({
      path: "daemon",
      claimedBy: "browser",
      toAcceptedMs: 13_600,
      acceptServerMs: 6627,
      acceptLocksMs: 5740.8,
      toTaskMs: 5700,
      toClaimMs: 2000,
      attempts: 1,
      speakServerMs: 7720,
      speakChars: 156
    });
    expect(third.toExecuteMs).toBeCloseTo(6800, 0);
    expect(third.toFirstAudioMs).toBeCloseTo(38_600, 0);
  });

  it("flags a stalled turn and never borrows a later turn's audio for it", () => {
    const first = report.turns[0]!;
    expect(first.attempts).toBe(2);
    expect(first.runtimeLookupFailed).toBe(true);
    expect(first.toClaimMs).toBe(65_600);
    // Its reply was synthesized after the next utterance: that audio belongs to turn two.
    expect(first.toFirstAudioMs).toBeNull();
    expect(report.turns[1]!.toFirstAudioMs).toBeCloseTo(24_100, 0);
  });

  it("counts the load signals: 546 by route, CPU limit, per-task reads", () => {
    expect(report.workerLimit).toEqual({ "/v1/daemon/claims": 1, "/v1/daemon/tasks/:id": 1 });
    expect(report.cpuTimeExceeded).toBe(1);
    expect(report.taskReads).toBe(2);
  });

  it("summarises voice beacons only", () => {
    expect(report.beacons).toEqual({
      "voice.first_audio_ms": { count: 2, p50: 20976, p90: 35329 }
    });
  });

  it("joins an Edge agent turn by its conversation", () => {
    const edge = joinVoiceTurns([
      json(0, { event: "voice.transcribed", ms: 900 }),
      json(1.5, {
        event: "message_accepted",
        conversationId: "shop",
        agentTurn: true,
        serverMs: 400
      }),
      json(3, {
        event: "agent_turn_completed",
        conversationId: "other",
        firstTextMs: 9,
        durationMs: 9
      }),
      json(4.5, {
        event: "agent_turn_completed",
        conversationId: "shop",
        firstTextMs: 1267,
        durationMs: 3724
      }),
      json(6, { event: "voice.spoken", textChars: 40, ms: 1100 })
    ]).turns[0]!;
    expect(edge).toMatchObject({
      path: "agent_turn",
      agentFirstTextMs: 1267,
      agentDurationMs: 3724
    });
    expect(edge.toFirstAudioMs).toBe(6000);
  });

  it("takes the lead request as first audio when two speech requests overlap", () => {
    const turn = joinVoiceTurns([
      json(0, { event: "voice.transcribed", ms: 900 }),
      json(1.5, {
        event: "message_accepted",
        conversationId: "shop",
        agentTurn: true,
        serverMs: 400
      }),
      json(4, {
        event: "agent_turn_completed",
        conversationId: "shop",
        firstTextMs: 900,
        durationMs: 2500
      }),
      // The lead (60 characters) and the rest were requested together at about 4.2 s; this time
      // the rest came back first, so the first line logged is not the lead.
      json(4.95, { event: "voice.spoken", textChars: 300, ms: 700 }),
      json(5.5, { event: "voice.spoken", textChars: 60, ms: 1300 }),
      json(9, { event: "voice.transcribed", ms: 700 }),
      json(20, { event: "voice.spoken", textChars: 10, ms: 300 })
    ]).turns;
    expect(turn[0]).toMatchObject({ speakChars: 60, speakServerMs: 1300, toFirstAudioMs: 5500 });
    // The next turn gets its own reply, never the first turn's other request.
    expect(turn[1]).toMatchObject({ speakChars: 10 });
  });

  it("renders a table without identifiers", () => {
    const table = renderVoiceTurnReport(report);
    expect(table).toContain("| 12-03T08:44:49 |");
    expect(table).toContain("2 (lookup failed)");
    expect(table).not.toMatch(/task-\d|c1|8cff72c7/u);
  });
});

describe("log parsing helpers", () => {
  it("reads zone-less log times as UTC, and microseconds", () => {
    expect(logTimestampMs("2026-12-03T08:43:02.242000")).toBe(
      Date.parse("2026-12-03T08:43:02.242Z")
    );
    expect(logTimestampMs(1_796_287_382_242_000)).toBe(1_796_287_382_242);
  });

  it("templates routes and parses Server-Timing", () => {
    expect(
      routeTemplate(
        "/functions/v1/api/v1/daemon/claims/9e47e33d-86c6-45eb-9d7a-71ee45ce355a/execute?x=1"
      )
    ).toBe("/v1/daemon/claims/:id/execute");
    expect(parseServerTiming("txOpen;dur=25.7, locks;dur=14.5")).toEqual({
      txOpen: 25.7,
      locks: 14.5
    });
    expect(parseLogMessage(0, "booted (time: 78ms)")).toBeNull();
    expect(parseLogMessage(0, "{not json")).toBeNull();
  });

  it("takes the nearest-rank percentile", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5, 1, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4], 90)).toBe(4);
  });
});
