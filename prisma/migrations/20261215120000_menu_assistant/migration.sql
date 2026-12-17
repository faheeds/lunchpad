-- Menu assistant (rules + Postgres search, no LLM). Additive only: every new
-- column is nullable or has a default, so existing rows and running code are
-- unaffected.

-- CreateEnum
CREATE TYPE "AssistantSource" AS ENUM ('TEXT', 'VOICE', 'CHIP');

-- AlterTable
ALTER TABLE "MenuItem"
  ADD COLUMN "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "ingredients" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "kidFriendly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Restaurant"
  ADD COLUMN "assistantEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "assistantFaq" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "allergenNotice" TEXT;

-- CreateTable
CREATE TABLE "AssistantQuery" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "q" TEXT NOT NULL,
  "intent" JSONB NOT NULL,
  "resultCount" INTEGER NOT NULL,
  "matchedItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "addedItemId" TEXT,
  "source" "AssistantSource" NOT NULL DEFAULT 'TEXT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssistantQuery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantQuery_restaurantId_createdAt_idx" ON "AssistantQuery"("restaurantId", "createdAt");

-- AddForeignKey
ALTER TABLE "AssistantQuery" ADD CONSTRAINT "AssistantQuery_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
