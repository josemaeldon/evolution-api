ALTER TABLE "Instance" ADD COLUMN "voipEnabled" BOOLEAN;
-- Existing companies inherit the legacy allow-list until explicitly configured.
ALTER TABLE "ManagerCompany" ADD COLUMN "voipEnabled" BOOLEAN;
ALTER TABLE "ManagerCompany" ALTER COLUMN "voipEnabled" SET DEFAULT false;
ALTER TABLE "ManagerCompany" ADD COLUMN "voipVoice" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "voipVideo" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "voipIncoming" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "voipOutgoing" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "maxVoipInstances" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ManagerUser" ADD COLUMN "voipAllowed" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "ManagerVoipAudit" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" VARCHAR(50) NOT NULL,
  "targetId" TEXT,
  "details" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ManagerVoipAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManagerVoipAudit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "ManagerCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ManagerVoipAudit_companyId_createdAt_idx" ON "ManagerVoipAudit"("companyId", "createdAt");
