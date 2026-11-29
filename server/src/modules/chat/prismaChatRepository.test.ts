import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaChatRepository } from "./prismaChatRepository";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseDescribe = databaseUrl ? describe : describe.skip;

function makePrisma() {
  return {
    $queryRaw: vi.fn(async () => []),
    session: {
      upsert: vi.fn(async () => ({})),
      findUnique: vi.fn(async () => ({ id: "session-id" })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    message: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({
        id: "message-id",
        role: "bot",
        content: "Hello",
        intent: "greeting",
        confidence: 0.9,
        source: "dialogflow",
        isFallback: false,
        latencyMs: 4,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        feedback: { rating: "up" },
      })),
    },
    feedback: {
      upsert: vi.fn(async () => ({})),
    },
  } as unknown as PrismaClient;
}

describe("PrismaChatRepository unit behavior", () => {
  it("checks database readiness and creates sessions idempotently", async () => {
    const prisma = makePrisma();
    const repository = new PrismaChatRepository(prisma);

    await repository.ping();
    await repository.ensureSession("session-id");

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(prisma.session.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "session-id" },
        update: { updatedAt: expect.any(Date) },
        create: { id: "session-id" },
      }),
    );
  });

  it("returns recent messages in chronological order", async () => {
    const prisma = makePrisma();
    prisma.message.findMany = vi.fn(async () => [
      { role: "bot", content: "new" },
      { role: "user", content: "old" },
    ]) as never;
    const repository = new PrismaChatRepository(prisma);

    await expect(repository.recentMessages("session-id", 5)).resolves.toEqual([
      { role: "user", content: "old" },
      { role: "bot", content: "new" },
    ]);
  });

  it("maps created messages into the shared DTO", async () => {
    const repository = new PrismaChatRepository(makePrisma());

    await expect(
      repository.createMessage({
        sessionId: "session-id",
        role: "bot",
        content: "Hello",
        source: "dialogflow",
      }),
    ).resolves.toMatchObject({
      id: "message-id",
      role: "bot",
      content: "Hello",
      feedback: "up",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("handles absent sessions and cursors before querying a message page", async () => {
    const prisma = makePrisma();
    const repository = new PrismaChatRepository(prisma);
    prisma.session.findUnique = vi.fn(async () => null) as never;
    await expect(repository.listMessages("missing", 10)).resolves.toBeNull();
    expect(prisma.message.findMany).not.toHaveBeenCalled();

    prisma.session.findUnique = vi.fn(async () => ({
      id: "session-id",
    })) as never;
    await expect(
      repository.listMessages("session-id", 10, "missing-cursor"),
    ).resolves.toEqual({ messages: [], nextCursor: null });
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });

  it("paginates messages and stores feedback only for bot replies", async () => {
    const prisma = makePrisma();
    const repository = new PrismaChatRepository(prisma);
    const first = {
      id: "first",
      role: "user",
      content: "Hi",
      intent: null,
      confidence: null,
      source: "system",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      isFallback: false,
      latencyMs: null,
      feedback: null,
    };
    const second = { ...first, id: "second" };
    prisma.message.findMany = vi.fn(async () => [first, second]) as never;

    await expect(
      repository.listMessages("session-id", 1),
    ).resolves.toMatchObject({
      messages: [{ id: "first" }],
      nextCursor: "first",
    });

    prisma.message.findFirst = vi.fn(async () => ({
      id: "bot-message",
    })) as never;
    prisma.message.findMany = vi.fn(async () => [second]) as never;
    await expect(
      repository.listMessages("session-id", 10, "bot-message"),
    ).resolves.toMatchObject({
      messages: [{ id: "second" }],
      nextCursor: null,
    });

    prisma.message.findFirst = vi.fn(async () => null) as never;
    await expect(repository.saveFeedback("user-message", "down")).resolves.toBe(
      false,
    );
    prisma.message.findFirst = vi.fn(async () => ({
      id: "bot-message",
    })) as never;
    await expect(
      repository.saveFeedback("bot-message", "up", "Helpful"),
    ).resolves.toBe(true);
    expect(prisma.feedback.upsert).toHaveBeenCalledOnce();
  });

  it("deletes a session and its dependent data", async () => {
    const prisma = makePrisma();
    const repository = new PrismaChatRepository(prisma);

    await repository.deleteSession("session-id");

    expect(prisma.session.deleteMany).toHaveBeenCalledWith({
      where: { id: "session-id" },
    });
  });

  it("uses an atomic database write for the shared daily LLM budget", async () => {
    const prisma = makePrisma();
    prisma.$queryRaw = vi.fn(async () => [{ requests: 1 }]) as never;
    const repository = new PrismaChatRepository(prisma);

    await expect(repository.consumeLlmDailyQuota(50)).resolves.toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });
});

databaseDescribe("PrismaChatRepository (PostgreSQL integration)", () => {
  let prisma: PrismaClient;
  let repository: PrismaChatRepository;

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    });
    await prisma.$connect();
    repository = new PrismaChatRepository(prisma);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("persists exchanges, paginates history, stores feedback, and cascades deletion", async () => {
    const sessionId = randomUUID();
    await repository.ping();
    await repository.ensureSession(sessionId);
    const userMessage = await repository.createMessage({
      sessionId,
      role: "user",
      content: "I feel stressed",
      source: "system",
    });
    const botMessage = await repository.createMessage({
      sessionId,
      role: "bot",
      content: "Try a short breathing exercise.",
      intent: "support",
      confidence: 0.9,
      source: "dialogflow",
    });

    const firstPage = await repository.listMessages(sessionId, 1);
    expect(firstPage?.messages).toHaveLength(1);
    expect(firstPage?.nextCursor).toBe(firstPage?.messages[0]?.id);
    const secondPage = await repository.listMessages(
      sessionId,
      1,
      firstPage?.nextCursor ?? "",
    );
    expect(
      new Set([firstPage?.messages[0]?.id, secondPage?.messages[0]?.id]),
    ).toEqual(new Set([userMessage.id, botMessage.id]));
    expect(secondPage?.nextCursor).toBeNull();
    const repositoryContext = await repository.recentMessages(sessionId, 5);
    const expectedContext = await prisma.message.findMany({
      where: { sessionId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
      select: { role: true, content: true },
    });
    expect(repositoryContext).toEqual(expectedContext.reverse());

    expect(await repository.saveFeedback(botMessage.id, "up", "Helpful")).toBe(
      true,
    );
    expect(await repository.saveFeedback(userMessage.id, "up")).toBe(false);
    expect(
      (await repository.listMessages(sessionId, 10))?.messages.find(
        (message) => message.id === botMessage.id,
      )?.feedback,
    ).toBe("up");
    await repository.deleteSession(sessionId);
    expect(await repository.listMessages(sessionId, 10)).toBeNull();
    expect(
      await prisma.feedback.count({ where: { messageId: botMessage.id } }),
    ).toBe(0);
  });
});
