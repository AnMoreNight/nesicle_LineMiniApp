-- AlterTable
ALTER TABLE "cases" ADD COLUMN     "inspectionDeadline" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "listingEndDate" DATE;
