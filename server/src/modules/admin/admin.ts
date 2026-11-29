import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export interface AdminAnalytics {
  totalSessions: number;
  totalMessages: number;
  messagesPerDay: Array<{ date: string; count: number }>;
  answerShare: { dialogflow: number; llm: number; system: number };
  fallbackRate: number;
  latencyMs: { p50: number | null; p95: number | null };
  topIntents: Array<{ intent: string; count: number }>;
  positiveFeedbackRatio: number | null;
  safetyFlagCount: number;
}

export interface AdminAnalyticsProvider {
  getAnalytics(): Promise<AdminAnalytics>;
}

function constantTimeEqual(left: string, right: string) {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

export function verifyAdminPassword(
  configuredPassword: string | undefined,
  candidate: string,
) {
  const matches = constantTimeEqual(configuredPassword ?? "", candidate);
  return Boolean(configuredPassword) && matches;
}

export function createAdminSessionToken(password: string, now = Date.now()) {
  const expiresAt = now + SESSION_TTL_MS;
  const signature = createHmac("sha256", password)
    .update(String(expiresAt))
    .digest("hex");
  return `${expiresAt}.${signature}`;
}

export function isValidAdminSessionToken(
  password: string | undefined,
  token: string | undefined,
  now = Date.now(),
) {
  if (!password || !token) {
    return false;
  }
  const [expiresAtText, signature, extra] = token.split(".");
  const expiresAt = Number(expiresAtText);
  if (
    extra !== undefined ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= now ||
    !signature
  ) {
    return false;
  }

  const expected = createHmac("sha256", password)
    .update(String(expiresAt))
    .digest("hex");
  return constantTimeEqual(signature, expected);
}

type CountRow = { count: number };

export class PrismaAdminAnalyticsProvider implements AdminAnalyticsProvider {
  constructor(private readonly prisma: PrismaClient) {}

  async getAnalytics(): Promise<AdminAnalytics> {
    const [
      totals,
      dailyRows,
      sourceRows,
      fallbackRows,
      latencyRows,
      intentRows,
      feedbackRows,
      safetyRows,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<{ sessions: number; messages: number }>>`
        SELECT
          (SELECT COUNT(*)::int FROM "Session") AS sessions,
          (SELECT COUNT(*)::int FROM "Message") AS messages
      `,
      this.prisma.$queryRaw<Array<{ date: string; count: number }>>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS date,
               COUNT(*)::int AS count
        FROM "Message"
        WHERE "createdAt" >= CURRENT_DATE - INTERVAL '13 days'
        GROUP BY date_trunc('day', "createdAt")
        ORDER BY date_trunc('day', "createdAt")
      `,
      this.prisma.$queryRaw<Array<{ source: string; count: number }>>`
        SELECT "source"::text AS source, COUNT(*)::int AS count
        FROM "Message"
        WHERE "role" = 'bot'
        GROUP BY "source"
      `,
      this.prisma.$queryRaw<Array<{ rate: number | null }>>`
        SELECT COALESCE(AVG(CASE WHEN "isFallback" THEN 1.0 ELSE 0.0 END), 0)::float8 AS rate
        FROM "Message"
        WHERE "role" = 'bot' AND "source" != 'system'
      `,
      this.prisma.$queryRaw<Array<{ p50: number | null; p95: number | null }>>`
        SELECT
          percentile_cont(0.50) WITHIN GROUP (ORDER BY "latencyMs") AS p50,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs") AS p95
        FROM "Message"
        WHERE "role" = 'bot' AND "source" != 'system' AND "latencyMs" IS NOT NULL
      `,
      this.prisma.$queryRaw<Array<{ intent: string; count: number }>>`
        SELECT "intent", COUNT(*)::int AS count
        FROM "Message"
        WHERE "role" = 'bot' AND "intent" IS NOT NULL
        GROUP BY "intent"
        ORDER BY count DESC
        LIMIT 8
      `,
      this.prisma.$queryRaw<Array<{ positive: number; total: number }>>`
        SELECT
          COUNT(*) FILTER (WHERE "rating" = 'up')::int AS positive,
          COUNT(*)::int AS total
        FROM "Feedback"
      `,
      this.prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count FROM "SafetyEvent"
      `,
    ]);

    const dailyByDate = new Map(dailyRows.map((row) => [row.date, row.count]));
    const today = new Date();
    const messagesPerDay = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(today.getUTCDate() - (13 - index));
      const key = date.toISOString().slice(0, 10);
      return { date: key, count: dailyByDate.get(key) ?? 0 };
    });
    const answerShare = { dialogflow: 0, llm: 0, system: 0 };
    for (const row of sourceRows) {
      if (row.source in answerShare) {
        answerShare[row.source as keyof typeof answerShare] = row.count;
      }
    }

    const total = feedbackRows[0]?.total ?? 0;
    return {
      totalSessions: totals[0]?.sessions ?? 0,
      totalMessages: totals[0]?.messages ?? 0,
      messagesPerDay,
      answerShare,
      fallbackRate: fallbackRows[0]?.rate ?? 0,
      latencyMs: {
        p50: latencyRows[0]?.p50 ?? null,
        p95: latencyRows[0]?.p95 ?? null,
      },
      topIntents: intentRows,
      positiveFeedbackRatio:
        total > 0 ? (feedbackRows[0]?.positive ?? 0) / total : null,
      safetyFlagCount: safetyRows[0]?.count ?? 0,
    };
  }
}
