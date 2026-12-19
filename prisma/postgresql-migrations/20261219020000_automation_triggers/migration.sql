ALTER TABLE "Instance"
  ADD COLUMN "automationDefaultFlowId" TEXT,
  ADD COLUMN "automationTriggerMode" VARCHAR(20) NOT NULL DEFAULT 'off',
  ADD COLUMN "automationKeyword" VARCHAR(100);

ALTER TABLE "Chat"
  ADD COLUMN "finalizedAt" TIMESTAMP(3),
  ADD COLUMN "automationOpenedAt" TIMESTAMP(3);
