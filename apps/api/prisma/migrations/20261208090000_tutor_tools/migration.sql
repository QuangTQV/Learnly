-- CreateEnum
CREATE TYPE "EngagementOrigin" AS ENUM ('MARKETPLACE', 'TUTOR_OWN');

-- CreateEnum
CREATE TYPE "InviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('SENT', 'PARENT_MARKED_PAID', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "HomeworkStatus" AS ENUM ('SUBMITTED', 'REVIEWED');

-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE 'HOMEWORK';

-- DropForeignKey
ALTER TABLE "engagements" DROP CONSTRAINT "engagements_applicationId_fkey";

-- DropForeignKey
ALTER TABLE "engagements" DROP CONSTRAINT "engagements_requestId_fkey";

-- AlterTable
ALTER TABLE "engagements" ADD COLUMN     "locationNote" TEXT,
ADD COLUMN     "origin" "EngagementOrigin" NOT NULL DEFAULT 'MARKETPLACE',
ALTER COLUMN "requestId" DROP NOT NULL,
ALTER COLUMN "applicationId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "pushedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "tutor_profiles" ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountNo" TEXT,
ADD COLUMN     "bankBin" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "calendarToken" TEXT;

-- CreateTable
CREATE TABLE "class_invites" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "tutorId" UUID NOT NULL,
    "studentName" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "gradeLevelId" TEXT NOT NULL,
    "mode" "LearningMode" NOT NULL,
    "hourlyRate" INTEGER NOT NULL,
    "sessionMinutes" INTEGER NOT NULL,
    "schedule" JSONB NOT NULL,
    "startDate" DATE NOT NULL,
    "locationNote" TEXT,
    "message" TEXT,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "engagementId" UUID,
    "acceptedById" UUID,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tuition_invoices" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "engagementId" UUID NOT NULL,
    "tutorId" UUID NOT NULL,
    "payerUserId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "sessionsAmount" INTEGER NOT NULL,
    "adjustment" INTEGER NOT NULL DEFAULT 0,
    "adjustmentNote" TEXT,
    "total" INTEGER NOT NULL,
    "note" TEXT,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'SENT',
    "bankBin" TEXT NOT NULL,
    "bankAccountNo" TEXT NOT NULL,
    "bankAccountName" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "parentMarkedPaidAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tuition_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homework_submissions" (
    "id" UUID NOT NULL,
    "engagementId" UUID NOT NULL,
    "sessionId" UUID,
    "generationId" UUID,
    "submittedById" UUID NOT NULL,
    "note" TEXT,
    "fileIds" TEXT[],
    "status" "HomeworkStatus" NOT NULL DEFAULT 'SUBMITTED',
    "feedback" TEXT,
    "score" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homework_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_invites_code_key" ON "class_invites"("code");

-- CreateIndex
CREATE UNIQUE INDEX "class_invites_engagementId_key" ON "class_invites"("engagementId");

-- CreateIndex
CREATE INDEX "class_invites_tutorId_createdAt_idx" ON "class_invites"("tutorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "tuition_invoices_number_key" ON "tuition_invoices"("number");

-- CreateIndex
CREATE INDEX "tuition_invoices_engagementId_period_idx" ON "tuition_invoices"("engagementId", "period");

-- CreateIndex
CREATE INDEX "tuition_invoices_tutorId_status_idx" ON "tuition_invoices"("tutorId", "status");

-- CreateIndex
CREATE INDEX "tuition_invoices_status_dueAt_idx" ON "tuition_invoices"("status", "dueAt");

-- CreateIndex
CREATE INDEX "homework_submissions_engagementId_createdAt_idx" ON "homework_submissions"("engagementId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "push_subscriptions_userId_idx" ON "push_subscriptions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "users_calendarToken_key" ON "users"("calendarToken");

-- AddForeignKey
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "learning_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "request_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_invites" ADD CONSTRAINT "class_invites_tutorId_fkey" FOREIGN KEY ("tutorId") REFERENCES "tutor_profiles"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_invites" ADD CONSTRAINT "class_invites_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "engagements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tuition_invoices" ADD CONSTRAINT "tuition_invoices_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "engagements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tuition_invoices" ADD CONSTRAINT "tuition_invoices_payerUserId_fkey" FOREIGN KEY ("payerUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "engagements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

