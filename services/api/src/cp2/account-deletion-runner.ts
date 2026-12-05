import type { AccountDeletionPurgeRunSummary, Cp2Store } from "./store.js";
import type { SmsErasureResult } from "../messaging/sms-gateway/service.js";
import { createIntervalRunner } from "./interval-runner.js";

const defaultIntervalMs = 24 * 60 * 60 * 1000;

export interface AccountDeletionRunnerOptions {
  store: Pick<Cp2Store, "purgeExpiredAccountDeletions" | "purgeExpiredShopDeletions"> &
    Partial<
      Pick<
        Cp2Store,
        "purgeSmsCompanionDataForPurgedShops" | "beginSmsErasureRun" | "endSmsErasureRun"
      >
    >;
  intervalMs?: number;
  runOnStart?: boolean;
  now?: () => Date;
  onResult?: (result: DeletionPurgeRunSummary) => void;
  onError?: (error: unknown) => void;
  /** The shop SMS sweep failed; account purges still ran. Reported separately from onError. */
  onSmsShopErasureError?: (error: unknown) => void;
  timeScheduledJob?: <R>(job: string, fn: () => Promise<R>) => Promise<R>;
}

export interface AccountDeletionRunner {
  runNow: () => Promise<DeletionPurgeRunSummary | null>;
  stop: () => Promise<void>;
}

export interface DeletionPurgeRunSummary {
  shopsPurged: number;
  /** SMS companion rows erased for purged shops; null without a companion; "failed" on error. */
  smsShopErasure?: SmsErasureResult | null | "failed";
  accounts: AccountDeletionPurgeRunSummary;
}

export function startAccountDeletionRunner(
  options: AccountDeletionRunnerOptions
): AccountDeletionRunner {
  return createIntervalRunner({
    job: "account_deletion_purge",
    intervalMs: normalizeInterval(options.intervalMs),
    run: async () => {
      const now = options.now?.() ?? new Date();
      options.store.beginSmsErasureRun?.();
      try {
        const shopsPurged = options.store.purgeExpiredShopDeletions(now);
        const eraseSms = options.store.purgeSmsCompanionDataForPurgedShops;
        let smsShopErasure: DeletionPurgeRunSummary["smsShopErasure"] = null;
        if (eraseSms !== undefined) {
          // Its own failure must not hold back account purges; the next run catches it up.
          try {
            smsShopErasure = await eraseSms.call(options.store, now);
          } catch (error) {
            smsShopErasure = "failed";
            options.onSmsShopErasureError?.(error);
          }
        }
        const result: DeletionPurgeRunSummary = {
          shopsPurged,
          smsShopErasure,
          accounts: await options.store.purgeExpiredAccountDeletions(now)
        };
        return result;
      } finally {
        options.store.endSmsErasureRun?.();
      }
    },
    ...(options.runOnStart === undefined ? {} : { runOnStart: options.runOnStart }),
    ...(options.onResult === undefined ? {} : { onResult: options.onResult }),
    ...(options.onError === undefined ? {} : { onError: options.onError }),
    ...(options.timeScheduledJob === undefined
      ? {}
      : { timeScheduledJob: options.timeScheduledJob })
  });
}

function normalizeInterval(value: number | undefined): number {
  if (value === undefined) return defaultIntervalMs;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("Account deletion runner interval must be a positive integer.");
  }
  return value;
}
