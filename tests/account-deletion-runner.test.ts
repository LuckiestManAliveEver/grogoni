import { afterEach, describe, expect, it, vi } from "vitest";
import {
  startAccountDeletionRunner,
  type DeletionPurgeRunSummary
} from "../services/api/src/cp2/account-deletion-runner";
import type { AccountDeletionPurgeRunSummary } from "../services/api/src/cp2/store";

const completedSummary: AccountDeletionPurgeRunSummary = {
  checked: 1,
  completed: 1,
  partiallyFailed: 0,
  skipped: 0
};
const completedRun: DeletionPurgeRunSummary = {
  shopsPurged: 2,
  smsShopErasure: null,
  accounts: completedSummary
};

describe("account deletion runner", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs at startup, prevents overlaps, and stops its timer", async () => {
    vi.useFakeTimers();
    let resolveFirstRun: ((result: AccountDeletionPurgeRunSummary) => void) | undefined;
    const firstRun = new Promise<AccountDeletionPurgeRunSummary>((resolve) => {
      resolveFirstRun = resolve;
    });
    const purgeExpiredShopDeletions = vi.fn().mockReturnValue(2);
    const purgeExpiredAccountDeletions = vi
      .fn()
      .mockImplementationOnce(() => firstRun)
      .mockResolvedValue(completedSummary);
    const runner = startAccountDeletionRunner({
      store: { purgeExpiredAccountDeletions, purgeExpiredShopDeletions },
      intervalMs: 1_000
    });

    expect(purgeExpiredShopDeletions).toHaveBeenCalledTimes(1);
    expect(purgeExpiredAccountDeletions).toHaveBeenCalledTimes(1);
    const overlappingRun = runner.runNow();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(purgeExpiredAccountDeletions).toHaveBeenCalledTimes(1);

    resolveFirstRun?.(completedSummary);
    await expect(overlappingRun).resolves.toEqual(completedRun);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(purgeExpiredShopDeletions).toHaveBeenCalledTimes(2);
    expect(purgeExpiredAccountDeletions).toHaveBeenCalledTimes(2);

    await runner.stop();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(purgeExpiredAccountDeletions).toHaveBeenCalledTimes(2);
    await expect(runner.runNow()).resolves.toBeNull();
  });

  it("erases SMS companion data for purged shops between the shop and account purges", async () => {
    const order: string[] = [];
    const erasure = {
      connections: 1,
      dispatches: 3,
      grants: 1,
      auditEvents: 4,
      upstreamAbandoned: 0,
      pendingConnections: 0
    };
    const runner = startAccountDeletionRunner({
      store: {
        purgeExpiredShopDeletions: vi.fn(() => (order.push("shops"), 1)),
        purgeSmsCompanionDataForPurgedShops: vi.fn(async () => (order.push("sms"), erasure)),
        purgeExpiredAccountDeletions: vi.fn(async () => (order.push("accounts"), completedSummary))
      },
      intervalMs: 60_000,
      runOnStart: false
    });
    await expect(runner.runNow()).resolves.toEqual({
      shopsPurged: 1,
      smsShopErasure: erasure,
      accounts: completedSummary
    });
    expect(order).toEqual(["shops", "sms", "accounts"]);
    await runner.stop();
  });

  it("a failing shop SMS sweep is reported and account purges still run", async () => {
    const onSmsShopErasureError = vi.fn();
    const onError = vi.fn();
    const beginSmsErasureRun = vi.fn();
    const purgeExpiredAccountDeletions = vi.fn(async () => completedSummary);
    const runner = startAccountDeletionRunner({
      store: {
        beginSmsErasureRun,
        purgeExpiredShopDeletions: vi.fn(() => 0),
        purgeSmsCompanionDataForPurgedShops: vi.fn(async () => {
          throw new Error("sms tables unavailable");
        }),
        purgeExpiredAccountDeletions
      },
      intervalMs: 60_000,
      runOnStart: false,
      onError,
      onSmsShopErasureError
    });
    await expect(runner.runNow()).resolves.toEqual({
      shopsPurged: 0,
      smsShopErasure: "failed",
      accounts: completedSummary
    });
    expect(beginSmsErasureRun).toHaveBeenCalledTimes(1);
    expect(purgeExpiredAccountDeletions).toHaveBeenCalledTimes(1);
    expect(onSmsShopErasureError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "sms tables unavailable" })
    );
    expect(onError).not.toHaveBeenCalled();
    await runner.stop();
  });

  it("rejects invalid interval configuration", () => {
    expect(() =>
      startAccountDeletionRunner({
        store: {
          purgeExpiredShopDeletions: vi.fn().mockReturnValue(0),
          purgeExpiredAccountDeletions: vi.fn().mockResolvedValue(completedSummary)
        },
        intervalMs: 0
      })
    ).toThrow("positive integer");
  });
});
