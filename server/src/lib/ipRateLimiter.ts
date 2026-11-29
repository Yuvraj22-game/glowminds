export interface IpRateLimiter {
  allow(ipAddress: string): Promise<boolean>;
}

export class InMemoryIpRateLimiter implements IpRateLimiter {
  private readonly events = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async allow(ipAddress: string) {
    const now = this.now();
    const timestamps = this.events.get(ipAddress) ?? [];
    while (
      timestamps[0] !== undefined &&
      timestamps[0] <= now - this.windowMs
    ) {
      timestamps.shift();
    }

    if (timestamps.length >= this.limit) {
      this.events.set(ipAddress, timestamps);
      return false;
    }

    timestamps.push(now);
    this.events.set(ipAddress, timestamps);
    if (this.events.size > 10_000) {
      for (const [key, values] of this.events) {
        while (values[0] !== undefined && values[0] <= now - this.windowMs) {
          values.shift();
        }
        if (values.length === 0) {
          this.events.delete(key);
        }
      }
    }
    return true;
  }
}
