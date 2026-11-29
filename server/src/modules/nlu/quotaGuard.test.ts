import { describe, expect, it } from "vitest";
import { QuotaGuard } from "./quotaGuard";

describe("QuotaGuard", () => {
  it("limits requests per minute and allows them after the rolling window", () => {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    const guard = new QuotaGuard(2, 10, () => now);

    expect(guard.consume()).toEqual({ allowed: true });
    expect(guard.consume()).toEqual({ allowed: true });
    expect(guard.consume()).toMatchObject({ allowed: false, reason: "rpm" });

    now += 60_001;
    expect(guard.consume()).toEqual({ allowed: true });
  });

  it("resets the daily budget at UTC midnight", () => {
    let now = Date.parse("2026-01-01T23:59:59.000Z");
    const guard = new QuotaGuard(10, 1, () => now);

    expect(guard.consume()).toEqual({ allowed: true });
    expect(guard.consume()).toMatchObject({ allowed: false, reason: "rpd" });

    now += 2_000;
    expect(guard.consume()).toEqual({ allowed: true });
  });
});
