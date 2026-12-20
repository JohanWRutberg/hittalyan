-- Instagram enligt schema: Stockholm kl. 9 och 18 varje dag, övriga köer en dag
-- i veckan kl. 19. Varje inlägg har fem alternativ att välja mellan.

-- En annons som föreslagits men inte valts får komma tillbaka en annan dag, så
-- annonsen är inte längre unik per inlägg. Att samma annons aldrig publiceras
-- två gånger sköts i koden (publishPost).
DROP INDEX "InstagramPost_listingId_key";
CREATE INDEX "InstagramPost_listingId_idx" ON "InstagramPost"("listingId");

ALTER TABLE "InstagramPost" ADD COLUMN "options" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "InstagramPost" ADD COLUMN "market" TEXT;
ALTER TABLE "InstagramPost" ADD COLUMN "slotAt" TIMESTAMP(3);

-- Gamla inlägg: kön står först i annonsens id ("stockholm:123"), och det enda
-- alternativet var den valda annonsen.
UPDATE "InstagramPost" SET "market" = split_part("listingId", ':', 1), "options" = ARRAY["listingId"];

-- Dagens förslag enligt det gamla upplägget publicerades kl. 17. Det upplägget
-- finns inte längre, så ett sådant förslag som fortfarande väntar läggs undan.
UPDATE "InstagramPost" SET "status" = 'expired', "decidedAt" = CURRENT_TIMESTAMP
  WHERE "status" = 'pending' AND "manual" = false;

CREATE UNIQUE INDEX "InstagramPost_market_slotAt_key" ON "InstagramPost"("market", "slotAt");
