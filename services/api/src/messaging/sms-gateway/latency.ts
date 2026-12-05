/**
 * In-process latency recorder for the SMS pipeline stages (Phase 7). Keeps a bounded ring per
 * stage and reports p50/p95/p99. Values are measured, never estimated.
 */
export type SmsLatencyStage =
  | "queue_acceptance"
  | "queue_wait"
  | "gateway_request"
  | "device_acknowledgement"
  | "carrier_delivery"
  | "webhook_processing";

export interface LatencySummary {
  count: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
}

export class SmsLatencyRecorder {
  private readonly samples = new Map<SmsLatencyStage, number[]>();

  constructor(private readonly capacity = 2_000) {}

  record(stage: SmsLatencyStage, milliseconds: number): void {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) return;
    const ring = this.samples.get(stage) ?? [];
    ring.push(milliseconds);
    if (ring.length > this.capacity) ring.shift();
    this.samples.set(stage, ring);
  }

  summary(): Record<SmsLatencyStage, LatencySummary> {
    const stages: SmsLatencyStage[] = [
      "queue_acceptance",
      "queue_wait",
      "gateway_request",
      "device_acknowledgement",
      "carrier_delivery",
      "webhook_processing"
    ];
    return Object.fromEntries(
      stages.map((stage) => [stage, percentiles(this.samples.get(stage) ?? [])])
    ) as Record<SmsLatencyStage, LatencySummary>;
  }
}

export function percentiles(values: number[]): LatencySummary {
  if (values.length === 0) return { count: 0, p50: null, p95: null, p99: null };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]!;
  return { count: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}
