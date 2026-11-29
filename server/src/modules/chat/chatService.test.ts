import { describe, expect, it, vi } from "vitest";
import { ChatService } from "./chatService";
import { chatMessageSchema, sessionIdSchema } from "./messageSchema";

describe("chat validation", () => {
  it("trims valid text and rejects blank or oversized messages", () => {
    expect(chatMessageSchema.parse("  hello  ")).toBe("hello");
    expect(chatMessageSchema.safeParse("   ").success).toBe(false);
    expect(chatMessageSchema.safeParse("x".repeat(1001)).success).toBe(false);
  });

  it("accepts UUID session tokens only", () => {
    expect(
      sessionIdSchema.safeParse("9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a").success,
    ).toBe(true);
    expect(sessionIdSchema.safeParse("not-a-session").success).toBe(false);
  });
});

describe("ChatService", () => {
  it("delegates text, persistent session, and configured language to the NLU provider", async () => {
    const result = {
      reply: "Hi",
      intent: "Greeting",
      confidence: 0.9,
      isFallback: false,
    };
    const detectIntent = vi.fn().mockResolvedValue(result);
    const service = new ChatService({ detectIntent }, "en-GB");

    await expect(
      service.sendMessage("hello", "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a"),
    ).resolves.toEqual(result);
    expect(detectIntent).toHaveBeenCalledWith(
      "hello",
      "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a",
      "en-GB",
    );
  });

  it("propagates NLU errors for the transport to handle safely", async () => {
    const service = new ChatService(
      {
        detectIntent: vi
          .fn()
          .mockRejectedValue(new Error("private provider details")),
      },
      "en-US",
    );

    await expect(service.sendMessage("hello", "session")).rejects.toThrow(
      "private provider details",
    );
  });
});
