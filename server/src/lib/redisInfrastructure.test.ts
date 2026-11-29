import { describe, expect, it, vi } from "vitest";
import { RedisMessageRateLimiter } from "./redisInfrastructure";

describe("RedisMessageRateLimiter", () => {
  it("uses a hashed IP key and configured sliding-window budget", async () => {
    const evalScript = vi.fn(async () => 1);
    const limiter = new RedisMessageRateLimiter(
      { eval: evalScript },
      30,
      10_000,
      () => 1_700_000_000_000,
    );

    await expect(limiter.allow("203.0.113.8")).resolves.toBe(true);
    expect(evalScript).toHaveBeenCalledWith(
      expect.stringContaining("ZREMRANGEBYSCORE"),
      {
        keys: [expect.stringMatching(/^glowminds:socket-rate:[a-f0-9]{64}$/)],
        arguments: ["1700000000000", "10000", "30", expect.any(String)],
      },
    );
  });

  it("rejects requests when Redis reports an exhausted window", async () => {
    const limiter = new RedisMessageRateLimiter(
      { eval: async () => 0 },
      1,
      1000,
    );
    await expect(limiter.allow("203.0.113.8")).resolves.toBe(false);
  });
});
