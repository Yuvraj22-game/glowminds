ALTER TABLE "Message"
ADD COLUMN "isFallback" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "latencyMs" INTEGER;

CREATE INDEX "Message_createdAt_role_source_idx"
ON "Message"("createdAt", "role", "source");

CREATE INDEX "Message_createdAt_isFallback_idx"
ON "Message"("createdAt", "isFallback");

CREATE TABLE "SafetyEvent" (
    "id" TEXT NOT NULL,
    "sessionId" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SafetyEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SafetyEvent_createdAt_idx" ON "SafetyEvent"("createdAt");

ALTER TABLE "SafetyEvent"
ADD CONSTRAINT "SafetyEvent_sessionId_fkey"
FOREIGN KEY ("sessionId") REFERENCES "Session"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LlmDailyQuota" (
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "LlmDailyQuota_pkey" PRIMARY KEY ("day")
);
