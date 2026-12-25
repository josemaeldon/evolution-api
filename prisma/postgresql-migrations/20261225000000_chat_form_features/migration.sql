ALTER TABLE "ChatForm" ADD COLUMN "mode" VARCHAR(12) NOT NULL DEFAULT 'single', ADD COLUMN "publicToken" VARCHAR(32), ADD COLUMN "contribution" JSONB;
CREATE UNIQUE INDEX "ChatForm_publicToken_key" ON "ChatForm"("publicToken");
ALTER TABLE "ChatFormSubmission" ADD COLUMN "paymentId" VARCHAR(32);
CREATE TABLE "ChatFormHeader" (
  "instanceId" TEXT NOT NULL PRIMARY KEY,
  "config" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChatFormHeader_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "ChatFormPdfSchedule" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "formId" TEXT NOT NULL,
  "remoteJid" VARCHAR(100) NOT NULL,
  "runAt" TIMESTAMP(3) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
  "claimAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "error" VARCHAR(250),
  CONSTRAINT "ChatFormPdfSchedule_formId_fkey" FOREIGN KEY ("formId") REFERENCES "ChatForm"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ChatFormPdfSchedule_status_runAt_idx" ON "ChatFormPdfSchedule"("status", "runAt");
