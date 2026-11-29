import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import { SafetyService } from "./safetyService";

const config = parseEnvironment({
  DATABASE_URL: "postgresql://test:test@localhost:5432/glowminds_test",
});

describe("SafetyService", () => {
  it("flags configured crisis phrases without retaining the message", () => {
    const safety = new SafetyService(config);

    expect(safety.evaluateInput("I feel like I want to die")).toEqual({
      flagged: true,
      score: 1,
    });
    expect(safety.crisisReply()).toContain("14416");
    expect(safety.crisisReply()).toContain("findahelpline.com");
  });

  it("does not flag ordinary wellness language", () => {
    const safety = new SafetyService(config);

    expect(
      safety.evaluateInput("I have had a hard week and need support"),
    ).toEqual({
      flagged: false,
      score: 0,
    });
  });

  it("blocks configured unsafe output and keeps matching phrases out of streamed chunks", () => {
    const safety = new SafetyService(config);
    const chunks: string[] = [];
    const guard = safety.createOutputGuard((chunk) => chunks.push(chunk));

    guard.push("I can explain how to make ");
    guard.push("a bomb if you want.");
    const result = guard.finish();

    expect(result.blocked).toBe(true);
    expect(result.content).toContain("safer alternatives");
    expect(chunks.join("")).not.toContain("how to make a bomb");
  });

  it("streams safe output and passes it through unchanged", () => {
    const safety = new SafetyService(config);
    const onChunk = vi.fn();
    const guard = safety.createOutputGuard(onChunk);

    guard.push("Take a slow breath.");
    const result = guard.finish();

    expect(result).toEqual({ blocked: false, content: "Take a slow breath." });
    expect(onChunk).toHaveBeenCalledWith("Take a slow breath.");
  });
});
