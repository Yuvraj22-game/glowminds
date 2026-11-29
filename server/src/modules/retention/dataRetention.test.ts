import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { DataRetentionJob } from "./dataRetention";

describe("DataRetentionJob", () => {
  it("deletes expired data using the configured retention window", async () => {
    const deleteExpiredData = vi.fn(async () => ({
      messages: 12,
      safetyEvents: 2,
      sessions: 3,
    }));
    const now = Date.UTC(2026, 0, 10);
    const job = new DataRetentionJob(
      { deleteExpiredData },
      7,
      pino({ level: "silent" }),
      () => now,
    );

    await expect(job.runOnce()).resolves.toEqual({
      messages: 12,
      safetyEvents: 2,
      sessions: 3,
    });
    expect(deleteExpiredData).toHaveBeenCalledWith(
      new Date(Date.UTC(2026, 0, 3)),
    );
  });

  it("allows the scheduled cleanup to be stopped", () => {
    vi.useFakeTimers();
    const deleteExpiredData = vi.fn(async () => ({
      messages: 0,
      safetyEvents: 0,
      sessions: 0,
    }));
    const job = new DataRetentionJob(
      { deleteExpiredData },
      7,
      pino({ level: "silent" }),
    );
    const stop = job.start();
    stop();

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(deleteExpiredData).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
