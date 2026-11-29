import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const demoConversations = [
  {
    sessionId: "11111111-1111-4111-8111-111111111111",
    turns: [
      {
        user: "I have been feeling stressed about a busy week.",
        bot: "That sounds like a lot to carry. Would a small pause or a short breathing exercise feel manageable?",
        intent: "stress_support",
        source: "dialogflow" as const,
        confidence: 0.91,
        latencyMs: 180,
        isFallback: false,
        feedback: "up" as const,
      },
      {
        user: "A short pause sounds possible.",
        bot: "Try letting your shoulders soften and taking three comfortable, unhurried breaths.",
        intent: "grounding_exercise",
        source: "llm" as const,
        confidence: 0.42,
        latencyMs: 740,
        isFallback: true,
        feedback: null,
      },
    ],
  },
  {
    sessionId: "22222222-2222-4222-8222-222222222222",
    turns: [
      {
        user: "I want to build a calmer bedtime routine.",
        bot: "A gentle routine can start small. You might choose one relaxing activity and keep it consistent for a few evenings.",
        intent: "sleep_habits",
        source: "dialogflow" as const,
        confidence: 0.88,
        latencyMs: 230,
        isFallback: false,
        feedback: "up" as const,
      },
    ],
  },
  {
    sessionId: "33333333-3333-4333-8333-333333333333",
    turns: [
      {
        user: "I am not sure how to describe my mood today.",
        bot: "That is okay. You could begin with one word for how your energy feels, without needing to explain it.",
        intent: null,
        source: "system" as const,
        confidence: 0,
        latencyMs: null,
        isFallback: true,
        feedback: null,
      },
    ],
  },
];

async function main() {
  for (const [conversationIndex, conversation] of demoConversations.entries()) {
    await prisma.session.upsert({
      where: { id: conversation.sessionId },
      update: { updatedAt: new Date() },
      create: { id: conversation.sessionId },
    });

    for (const [turnIndex, turn] of conversation.turns.entries()) {
      const baseTime = new Date(Date.now() - turnIndex * 60_000);
      const userMessageId = `demo-${conversationIndex + 1}-${turnIndex + 1}-user`;
      const botMessageId = `demo-${conversationIndex + 1}-${turnIndex + 1}-bot`;
      await prisma.message.upsert({
        where: { id: userMessageId },
        update: {},
        create: {
          id: userMessageId,
          sessionId: conversation.sessionId,
          role: "user",
          content: turn.user,
          source: "system",
          createdAt: baseTime,
        },
      });
      await prisma.message.upsert({
        where: { id: botMessageId },
        update: {},
        create: {
          id: botMessageId,
          sessionId: conversation.sessionId,
          role: "bot",
          content: turn.bot,
          intent: turn.intent,
          confidence: turn.confidence,
          source: turn.source,
          isFallback: turn.isFallback,
          latencyMs: turn.latencyMs,
          createdAt: new Date(baseTime.getTime() + 1000),
        },
      });
      if (turn.feedback) {
        await prisma.feedback.upsert({
          where: { messageId: botMessageId },
          update: { rating: turn.feedback },
          create: { messageId: botMessageId, rating: turn.feedback },
        });
      }
    }
  }
  console.info(`Seeded ${demoConversations.length} sample conversations.`);
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
