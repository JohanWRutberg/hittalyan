-- Fingeravtryck av de publicerade fotona, så att samma foton inte läggs ut igen under en annan annons.
ALTER TABLE "InstagramPost" ADD COLUMN "photoKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];
