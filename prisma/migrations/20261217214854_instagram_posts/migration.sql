-- CreateTable
CREATE TABLE "InstagramPost" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "caption" TEXT NOT NULL,
    "images" TEXT[],
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "mediaId" TEXT,
    "permalink" TEXT,
    "error" TEXT,

    CONSTRAINT "InstagramPost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstagramPost_listingId_key" ON "InstagramPost"("listingId");

-- CreateIndex
CREATE INDEX "InstagramPost_status_createdAt_idx" ON "InstagramPost"("status", "createdAt");
