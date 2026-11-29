export type QuotaDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: "rpm" | "rpd";
      retryAfterMs: number;
    };

export class QuotaGuard {
  private readonly requestTimes: number[] = [];
  private dayKey: string;
  private dailyRequests = 0;

  constructor(
    private readonly requestsPerMinute: number,
    private readonly requestsPerDay: number,
    private readonly now: () => number = Date.now,
  ) {
    this.dayKey = this.currentDay();
  }

  consume(): QuotaDecision {
    const now = this.now();
    const today = this.currentDay(now);
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.dailyRequests = 0;
    }

    while (
      this.requestTimes[0] !== undefined &&
      this.requestTimes[0] <= now - 60_000
    ) {
      this.requestTimes.shift();
    }

    if (this.dailyRequests >= this.requestsPerDay) {
      const nextDay = Date.parse(`${today}T00:00:00.000Z`) + 86_400_000;
      return { allowed: false, reason: "rpd", retryAfterMs: nextDay - now };
    }

    if (this.requestTimes.length >= this.requestsPerMinute) {
      return {
        allowed: false,
        reason: "rpm",
        retryAfterMs: Math.max(0, this.requestTimes[0]! + 60_000 - now),
      };
    }

    this.requestTimes.push(now);
    this.dailyRequests += 1;
    return { allowed: true };
  }

  private currentDay(timestamp = this.now()) {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
}
