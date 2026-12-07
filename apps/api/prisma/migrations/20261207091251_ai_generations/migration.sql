-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('LESSON_PLAN', 'WORKSHEET', 'SESSION_NOTE', 'PROFILE_WRITER', 'PROGRESS_REPORT', 'REQUEST_ASSIST');

-- CreateEnum
CREATE TYPE "AiStatus" AS ENUM ('SUCCEEDED', 'FAILED', 'REFUSED');

-- CreateTable
CREATE TABLE "ai_generations" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "engagementId" UUID,
    "title" TEXT NOT NULL DEFAULT '',
    "input" JSONB NOT NULL,
    "output" JSONB,
    "status" "AiStatus" NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "savedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_generations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_generations_userId_createdAt_idx" ON "ai_generations"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_generations_feature_createdAt_idx" ON "ai_generations"("feature", "createdAt");

-- CreateIndex
CREATE INDEX "ai_generations_engagementId_feature_createdAt_idx" ON "ai_generations"("engagementId", "feature", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_generations" ADD CONSTRAINT "ai_generations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_generations" ADD CONSTRAINT "ai_generations_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "engagements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
