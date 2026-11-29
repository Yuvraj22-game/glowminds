import { describe, expect, it } from "vitest";
import { InMemoryIpRateLimiter } from "./ipRateLimiter";

describe("InMemoryIpRateLimiter", () => {
  it("limits a shared IP window and resets after expiry", async () => {
    let now = 0;
    const limiter = new InMemoryIpRateLimiter(2, 1000, () => now);

    await expect(limiter.allow("192.0.2.1")).resolves.toBe(true);
    await expect(limiter.allow("192.0.2.1")).resolves.toBe(true);
    await expect(limiter.allow("192.0.2.1")).resolves.toBe(false);
    await expect(limiter.allow("192.0.2.2")).resolves.toBe(true);

    now = 1000;
    await expect(limiter.allow("192.0.2.1")).resolves.toBe(true);
  });
});
