-- CreateEnum
CREATE TYPE "OutcomeStatus" AS ENUM ('NOT_REPORTED', 'AWAITING_ADVERTISER', 'APPROVED', 'DEEMED_APPROVED', 'REJECTED', 'VOIDED');

-- CreateEnum
CREATE TYPE "ProgressAnswer" AS ENUM ('OUTCOME_OCCURRED', 'SCHEDULED', 'IN_PROGRESS', 'CANCELLED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "RewardType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "BaseTaxMode" AS ENUM ('TAX_INCLUDED', 'TAX_EXCLUDED');

-- CreateEnum
CREATE TYPE "DuplicateStatus" AS ENUM ('CANDIDATE', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('ADDITIONAL', 'CLAWBACK');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('OPEN', 'SETTLED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "PayoutMethod" ADD VALUE 'DIGITAL_GIFT';

-- AlterTable
ALTER TABLE "applications" ADD COLUMN     "advertiserNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "advertiserPaidAt" TIMESTAMP(3),
ADD COLUMN     "advertiserProgress" "ProgressAnswer",
ADD COLUMN     "advertiserProgressAt" TIMESTAMP(3),
ADD COLUMN     "advertiserReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "advertiserRespondedAt" TIMESTAMP(3),
ADD COLUMN     "advertiserResponseVia" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "advertiserScheduledDate" DATE,
ADD COLUMN     "advertiserToken" TEXT,
ADD COLUMN     "approvalDeadline" DATE,
ADD COLUMN     "checkCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "checksStoppedAt" TIMESTAMP(3),
ADD COLUMN     "checksStoppedReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "duplicateOfId" TEXT,
ADD COLUMN     "duplicateStatus" "DuplicateStatus",
ADD COLUMN     "extraBillingDueDate" DATE,
ADD COLUMN     "lastCheckAt" TIMESTAMP(3),
ADD COLUMN     "needsReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needsReviewAt" TIMESTAMP(3),
ADD COLUMN     "needsReviewReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "nextCheckAt" TIMESTAMP(3),
ADD COLUMN     "outcomeConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "outcomeDate" DATE,
ADD COLUMN     "outcomeStatus" "OutcomeStatus" NOT NULL DEFAULT 'NOT_REPORTED',
ADD COLUMN     "partnerProgress" "ProgressAnswer",
ADD COLUMN     "partnerProgressAt" TIMESTAMP(3),
ADD COLUMN     "partnerReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "partnerScheduledDate" DATE,
ADD COLUMN     "paymentHoldReason" TEXT,
ADD COLUMN     "paymentWaitingNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "referrerOutcomeDate" DATE,
ADD COLUMN     "rewardBaseAmount" INTEGER,
ADD COLUMN     "rewardRateBpApplied" INTEGER,
ADD COLUMN     "scheduledPaymentDate" DATE,
ADD COLUMN     "unansweredStreak" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "cases" ADD COLUMN     "approvalDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "inProgressRecheckDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "maxRechecks" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "progressCheckDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "rewardBaseLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "rewardBaseTaxMode" "BaseTaxMode",
ADD COLUMN     "rewardRateBp" INTEGER,
ADD COLUMN     "rewardType" "RewardType" NOT NULL DEFAULT 'FIXED',
ADD COLUMN     "unansweredRecheckDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "unknownRecheckDays" INTEGER NOT NULL DEFAULT 7;

-- AlterTable
ALTER TABLE "payout_requests" ADD COLUMN     "destination" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "scheduledDate" DATE;

-- AlterTable
ALTER TABLE "referrer_profiles" ADD COLUMN     "giftEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "payoutMethod" "PayoutMethod";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "application_events" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "actorName" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,

    CONSTRAINT "application_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_adjustments" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "type" "AdjustmentType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL DEFAULT '',
    "billingDueDate" DATE,
    "advertiserPaidAt" TIMESTAMP(3),
    "scheduledPaymentDate" DATE,
    "offsetPending" BOOLEAN NOT NULL DEFAULT false,
    "payoutRequestId" TEXT,
    "settledAt" TIMESTAMP(3),
    "settledVia" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "reward_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_events_applicationId_createdAt_idx" ON "application_events"("applicationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "applications_advertiserToken_key" ON "applications"("advertiserToken");

-- CreateIndex
CREATE INDEX "applications_nextCheckAt_idx" ON "applications"("nextCheckAt");

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_adjustments" ADD CONSTRAINT "reward_adjustments_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_adjustments" ADD CONSTRAINT "reward_adjustments_payoutRequestId_fkey" FOREIGN KEY ("payoutRequestId") REFERENCES "payout_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Existing data (no rows are deleted):
-- rewards the admin already confirmed or paid under the old flow count as approved outcomes.
UPDATE "applications" SET "outcomeStatus" = 'APPROVED' WHERE "rewardStatus" IN ('CONFIRMED', 'PAID');
-- outcomes partners already reported but not yet confirmed wait for the advertiser. No approval
-- deadline is set, so they are not auto-approved until the advertiser has been asked.
UPDATE "applications" SET "outcomeStatus" = 'AWAITING_ADVERTISER'
WHERE "referrerReportedAt" IS NOT NULL AND "rewardStatus" = 'UNCONFIRMED' AND "progressStatus" <> 'INELIGIBLE';
-- open applications with no outcome yet start the automatic progress checks: the first check is
-- sent 3 days after this release, at 10:00 Japan time.
UPDATE "applications"
SET "nextCheckAt" = ((date_trunc('day', now() AT TIME ZONE 'Asia/Tokyo') + interval '3 days 10 hours') AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'UTC'
WHERE "outcomeStatus" = 'NOT_REPORTED' AND "progressStatus" <> 'INELIGIBLE';
