/**
 * Where a production voice call turn spends its time, from the Edge function logs (read only).
 *
 *   node --env-file-if-exists=.env.local --import tsx scripts/measure-voice-turns.ts \
 *     [--from 2026-12-03T08:00:00Z] [--to 2026-12-03T09:00:00Z] [--out /tmp/voice-turns]
 *
 * Default window: the last 24 hours. Needs SUPABASE_ACCESS_TOKEN (Management API); the project
 * ref defaults to production and can be set with SUPABASE_PROJECT_REF. Writes report.md and
 * report.json under --out (default /tmp/voice-turns) and prints the table. The logs endpoint
 * returns at most 1,000 rows per query and refuses windows over a day, so the window is fetched in
 * hours and any hour that hits the cap is halved until it fits. Log lines hold durations, counts
 * and random ids only (never message text or audio); this script prints no ids.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  joinVoiceTurns,
  logTimestampMs,
  parseLogMessage,
  renderVoiceTurnReport,
  type LogRow
} from "./lib/voice-turn-latency.ts";

const rowCap = 1000;
const minimumWindowMs = 30_000;

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("SUPABASE_ACCESS_TOKEN is not set (it lives in .env.local).");
  process.exit(2);
}
const ref = process.env.SUPABASE_PROJECT_REF ?? "gnmndzsughifhboqvsgd";
const to = Date.parse(argument("to") ?? new Date().toISOString());
const from = Date.parse(argument("from") ?? new Date(to - 24 * 60 * 60 * 1000).toISOString());
const out = argument("out") ?? "/tmp/voice-turns";
if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
  console.error("--from and --to must be ISO times with from < to.");
  process.exit(2);
}

const events = [
  "voice.transcribed",
  "voice.spoken",
  "message_accepted",
  "agent_turn_completed",
  "daemon",
  "client_timing"
];
const sql = `select timestamp, event_message from logs
where JSONExtractString(event_message, 'event') in (${events.map((event) => `'${event}'`).join(",")})
   or (JSONExtractString(event_message, 'event') = 'edge_request_timing'
       and JSONExtractString(event_message, 'route') = '/v1/messages')
   or event_message like '% | 546 | %'
   or event_message like 'GET | % | %/v1/daemon/tasks/%'
   or event_message like 'CPU Time exceeded%'
order by timestamp`;

async function fetchWindow(start: number, end: number): Promise<LogRow[]> {
  const url = new URL(`https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/logs`);
  url.searchParams.set("sql", sql);
  url.searchParams.set("iso_timestamp_start", new Date(start).toISOString());
  url.searchParams.set("iso_timestamp_end", new Date(end).toISOString());
  const request = () => fetch(url, { headers: { authorization: `Bearer ${token}` } });
  // One retry after a dropped connection or DNS hiccup (seen on a flaky line).
  const response = await request().catch(
    async () => (await new Promise((resolve) => setTimeout(resolve, 2_000)), request())
  );
  if (!response.ok) throw new Error(`logs query failed: HTTP ${response.status}`);
  const body = (await response.json()) as {
    result?: Array<{ timestamp: number | string; event_message: string }>;
    error?: unknown;
  };
  if (!body.result) throw new Error(`logs query failed: ${JSON.stringify(body.error ?? body)}`);
  if (body.result.length >= rowCap && end - start > minimumWindowMs) {
    const middle = Math.floor((start + end) / 2);
    return [...(await fetchWindow(start, middle)), ...(await fetchWindow(middle, end))];
  }
  if (body.result.length >= rowCap)
    console.warn(`warning: ${new Date(start).toISOString()} still hits ${rowCap} rows; truncated`);
  return body.result
    .map((row) => {
      const at = logTimestampMs(row.timestamp);
      return parseLogMessage(at, row.event_message);
    })
    .filter((row): row is LogRow => row !== null);
}

const rows: LogRow[] = [];
for (let start = from; start < to; start += 60 * 60 * 1000)
  rows.push(...(await fetchWindow(start, Math.min(to, start + 60 * 60 * 1000))));
const report = joinVoiceTurns(rows);
const table = renderVoiceTurnReport(report);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.md"), `${table}\n`);
writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `${report.turns.length} voice turns, ${new Date(from).toISOString()} to ${new Date(to).toISOString()}\n`
);
console.log(table);
console.log(`\nWritten: ${join(out, "report.md")} and report.json`);
