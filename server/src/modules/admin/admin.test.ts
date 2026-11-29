import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  createAdminSessionToken,
  isValidAdminSessionToken,
  PrismaAdminAnalyticsProvider,
  verifyAdminPassword,
} from "./admin";

const password = "test-only-admin-password-that-is-long-enough";

describe("admin authentication", () => {
  it("compares passwords without accepting an unconfigured password", () => {
    expect(verifyAdminPassword(password, password)).toBe(true);
    expect(verifyAdminPassword(password, `${password}x`)).toBe(false);
    expect(verifyAdminPassword(undefined, password)).toBe(false);
  });

  it("accepts signed sessions until expiry and rejects altered or expired tokens", () => {
    const now = 1_700_000_000_000;
    const token = createAdminSessionToken(password, now);

    expect(isValidAdminSessionToken(password, token, now + 1)).toBe(true);
    expect(isValidAdminSessionToken(password, `${token}x`, now + 1)).toBe(
      false,
    );
    expect(
      isValidAdminSessionToken(password, token, now + 8 * 60 * 60 * 1000),
    ).toBe(false);
  });

  it("returns aggregate counts and never requests message content", async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ sessions: 2, messages: 7 }])
      .mockResolvedValueOnce([{ date: "2026-01-10", count: 3 }])
      .mockResolvedValueOnce([
        { source: "dialogflow", count: 4 },
        { source: "llm", count: 2 },
      ])
      .mockResolvedValueOnce([{ rate: 0.25 }])
      .mockResolvedValueOnce([{ p50: 100, p95: 400 }])
      .mockResolvedValueOnce([{ intent: "support", count: 3 }])
      .mockResolvedValueOnce([{ positive: 2, total: 3 }])
      .mockResolvedValueOnce([{ count: 1 }]);
    const provider = new PrismaAdminAnalyticsProvider({
      $queryRaw: queryRaw as PrismaClient["$queryRaw"],
    } as PrismaClient);

    await expect(provider.getAnalytics()).resolves.toMatchObject({
      totalSessions: 2,
      totalMessages: 7,
      answerShare: { dialogflow: 4, llm: 2, system: 0 },
      fallbackRate: 0.25,
      latencyMs: { p50: 100, p95: 400 },
      topIntents: [{ intent: "support", count: 3 }],
      positiveFeedbackRatio: 2 / 3,
      safetyFlagCount: 1,
    });
    expect(queryRaw).toHaveBeenCalledTimes(8);
  });
});
