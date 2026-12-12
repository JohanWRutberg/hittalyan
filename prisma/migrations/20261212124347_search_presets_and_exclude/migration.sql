-- AlterTable
ALTER TABLE "Listing" ALTER COLUMN "market" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Watch" ADD COLUMN     "uteslutKommuner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "uteslutStadsdelar" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SearchPreset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "market" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchPreset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SearchPreset_userId_market_idx" ON "SearchPreset"("userId", "market");

-- AddForeignKey
ALTER TABLE "SearchPreset" ADD CONSTRAINT "SearchPreset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
