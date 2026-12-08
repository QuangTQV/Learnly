-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE 'CHAT';

-- AlterTable
ALTER TABLE "conversation_participants" ADD COLUMN     "notifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "supportUserId" UUID;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "conversations_supportUserId_key" ON "conversations"("supportUserId");

