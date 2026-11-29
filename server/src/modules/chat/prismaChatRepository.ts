import type { PrismaClient } from "@prisma/client";
import type {
  ChatMessageDto,
  FeedbackRating,
  MessageRole,
  MessageSource,
} from "../../../../shared/events";
import type { ConversationTurn } from "../nlu/nluProvider";

export interface NewMessage {
  sessionId: string;
  role: MessageRole;
  content: string;
  intent?: string | null;
  confidence?: number | null;
  source: MessageSource;
  isFallback?: boolean;
  latencyMs?: number | null;
}

export interface RetentionResult {
  messages: number;
  safetyEvents: number;
  sessions: number;
}

export interface MessagePage {
  messages: ChatMessageDto[];
  nextCursor: string | null;
}

export interface ChatRepository {
  ping(): Promise<void>;
  ensureSession(sessionId: string): Promise<void>;
  recentMessages(sessionId: string, limit: number): Promise<ConversationTurn[]>;
  createMessage(message: NewMessage): Promise<ChatMessageDto>;
  listMessages(
    sessionId: string,
    limit: number,
    cursor?: string,
  ): Promise<MessagePage | null>;
  saveFeedback(
    messageId: string,
    rating: FeedbackRating,
    comment?: string,
  ): Promise<boolean>;
  deleteSession(sessionId: string): Promise<void>;
  createSafetyEvent(sessionId: string, score: number): Promise<void>;
  deleteExpiredData(cutoff: Date): Promise<RetentionResult>;
  consumeLlmDailyQuota(limit: number): Promise<boolean>;
}

export class PrismaChatRepository implements ChatRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async ping() {
    await this.prisma.$queryRaw`SELECT 1`;
  }

  async ensureSession(sessionId: string) {
    await this.prisma.session.upsert({
      where: { id: sessionId },
      update: { updatedAt: new Date() },
      create: { id: sessionId },
    });
  }

  async recentMessages(sessionId: string, limit: number) {
    const messages = await this.prisma.message.findMany({
      where: { sessionId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: { role: true, content: true },
    });
    return messages.reverse().map((message): ConversationTurn => ({
      role: message.role,
      content: message.content,
    }));
  }

  async createMessage(message: NewMessage) {
    const saved = await this.prisma.message.create({
      data: {
        sessionId: message.sessionId,
        role: message.role,
        content: message.content,
        intent: message.intent ?? null,
        confidence: message.confidence ?? null,
        source: message.source,
        isFallback: message.isFallback ?? false,
        latencyMs: message.latencyMs ?? null,
      },
      include: { feedback: true },
    });
    return this.toDto(saved);
  }

  async listMessages(sessionId: string, limit: number, cursor?: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true },
    });
    if (!session) {
      return null;
    }

    if (cursor) {
      const cursorMessage = await this.prisma.message.findFirst({
        where: { id: cursor, sessionId },
        select: { id: true },
      });
      if (!cursorMessage) {
        return { messages: [], nextCursor: null };
      }
    }

    const messages = await this.prisma.message.findMany({
      where: { sessionId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { feedback: true },
    });
    const hasNextPage = messages.length > limit;
    const page = hasNextPage ? messages.slice(0, limit) : messages;

    return {
      messages: page.map((message) => this.toDto(message)),
      nextCursor: hasNextPage ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async saveFeedback(
    messageId: string,
    rating: FeedbackRating,
    comment?: string,
  ) {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, role: "bot" },
      select: { id: true },
    });
    if (!message) {
      return false;
    }

    await this.prisma.feedback.upsert({
      where: { messageId },
      update: { rating, comment: comment ?? null },
      create: { messageId, rating, comment: comment ?? null },
    });
    return true;
  }

  async deleteSession(sessionId: string) {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  async createSafetyEvent(sessionId: string, score: number) {
    await this.prisma.safetyEvent.create({
      data: { sessionId, score },
      select: { id: true },
    });
  }

  async deleteExpiredData(cutoff: Date): Promise<RetentionResult> {
    return this.prisma.$transaction(async (transaction) => {
      const messages = await transaction.message.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
      const safetyEvents = await transaction.safetyEvent.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
      const sessions = await transaction.session.deleteMany({
        where: { updatedAt: { lt: cutoff } },
      });
      await transaction.llmDailyQuota.deleteMany({
        where: { day: { lt: cutoff } },
      });

      return {
        messages: messages.count,
        safetyEvents: safetyEvents.count,
        sessions: sessions.count,
      };
    });
  }

  async consumeLlmDailyQuota(limit: number) {
    const day = new Date().toISOString().slice(0, 10);
    const updated = await this.prisma.$queryRaw<Array<{ requests: number }>>`
      INSERT INTO "LlmDailyQuota" ("day", "requests")
      VALUES (${day}::date, 1)
      ON CONFLICT ("day") DO UPDATE
      SET "requests" = "LlmDailyQuota"."requests" + 1
      WHERE "LlmDailyQuota"."requests" < ${limit}
      RETURNING "requests"
    `;
    return updated.length > 0;
  }

  private toDto(
    message: Awaited<ReturnType<PrismaClient["message"]["create"]>> & {
      feedback?: { rating: FeedbackRating } | null;
    },
  ): ChatMessageDto {
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      intent: message.intent,
      confidence: message.confidence,
      source: message.source,
      isFallback: message.isFallback,
      latencyMs: message.latencyMs,
      createdAt: message.createdAt.toISOString(),
      feedback: message.feedback?.rating ?? null,
    };
  }
}
