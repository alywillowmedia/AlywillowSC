ALTER TABLE "SlidecartSettings"
ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'UTC';

CREATE TABLE IF NOT EXISTS "SlidecartSchedule" (
    "id" SERIAL NOT NULL,
    "settingsId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "cartTitle" TEXT NOT NULL,
    "customText" TEXT NOT NULL,
    "progressIntro" TEXT NOT NULL,
    "giftChooserText" TEXT NOT NULL,
    "discountCtaNote" TEXT NOT NULL,
    "tiers" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlidecartSchedule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SlidecartSchedule_settingsId_idx" ON "SlidecartSchedule"("settingsId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SlidecartSchedule_settingsId_fkey'
  ) THEN
    ALTER TABLE "SlidecartSchedule"
    ADD CONSTRAINT "SlidecartSchedule_settingsId_fkey"
    FOREIGN KEY ("settingsId") REFERENCES "SlidecartSettings"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
