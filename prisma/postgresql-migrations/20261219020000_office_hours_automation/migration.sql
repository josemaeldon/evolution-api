ALTER TABLE "Setting"
  ADD COLUMN "officeResponseMode" VARCHAR(20) NOT NULL DEFAULT 'message',
  ADD COLUMN "officeFlowId" VARCHAR(100);
