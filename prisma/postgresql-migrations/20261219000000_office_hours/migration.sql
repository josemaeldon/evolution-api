ALTER TABLE "Setting"
  ADD COLUMN "officeEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "officeTimezone" VARCHAR(100) NOT NULL DEFAULT 'America/Belem',
  ADD COLUMN "officeSchedule" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "officeMessage" TEXT NOT NULL DEFAULT '';
