ALTER TABLE "ChatForm" ADD COLUMN "sections" JSONB;
ALTER TABLE "ChatFormSubmission" ADD COLUMN "section" VARCHAR(120);
ALTER TABLE "ChatFormPdfSchedule" ADD COLUMN "options" JSONB;
ALTER TABLE "ChatFormPdfSchedule" ADD COLUMN "recurrence" VARCHAR(10) NOT NULL DEFAULT 'once', ADD COLUMN "anchorDay" INTEGER;
CREATE INDEX "ChatFormSubmission_section_idx" ON "ChatFormSubmission"("section");
