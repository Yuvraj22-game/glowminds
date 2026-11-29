import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const sessionId = randomUUID();
  await prisma.session.create({
    data: {
      id: sessionId,
      messages: {
        create: [
          {
            role: "bot",
            content: "Welcome to GlowMinds. How can I support you today?",
            source: "system",
          },
        ],
      },
    },
  });
  console.info("Created a sample GlowMinds session.");
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
