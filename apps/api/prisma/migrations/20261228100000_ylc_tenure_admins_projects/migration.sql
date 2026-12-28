-- AlterEnum
ALTER TYPE "FeePeriod" ADD VALUE IF NOT EXISTS 'HALF_YEAR';

-- AlterTable
ALTER TABLE "Club" ADD COLUMN "halfYearFeeAmount" INTEGER;
ALTER TABLE "Club" ADD COLUMN "registrationFeeAmount" INTEGER;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "deadlineDays" INTEGER;

-- AlterTable
ALTER TABLE "MemberProject" ADD COLUMN "dueAt" TIMESTAMP(3);
ALTER TABLE "MemberProject" ADD COLUMN "droppedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OrgSettings" ADD COLUMN "roleTimeLimits" JSONB;

-- CreateTable
CREATE TABLE "LevelCompletion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LevelCompletion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LevelCompletion_userId_levelId_key" ON "LevelCompletion"("userId", "levelId");
CREATE INDEX "LevelCompletion_userId_completedAt_idx" ON "LevelCompletion"("userId", "completedAt");

ALTER TABLE "LevelCompletion" ADD CONSTRAINT "LevelCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LevelCompletion" ADD CONSTRAINT "LevelCompletion_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "Level"("id") ON DELETE CASCADE ON UPDATE CASCADE;
