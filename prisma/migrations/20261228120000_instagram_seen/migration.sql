-- Alternativ som visats i inlägget och bytts ut, så att de aldrig föreslås igen.
ALTER TABLE "InstagramPost" ADD COLUMN "seen" TEXT[] DEFAULT ARRAY[]::TEXT[];
