CREATE TABLE "AutomationFlow" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "definition" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AutomationFlow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AutomationFlow_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AutomationFlow_instanceId_name_idx" ON "AutomationFlow"("instanceId", "name");

CREATE TABLE "AutomationSession" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "remoteJid" VARCHAR(255) NOT NULL,
  "definition" JSONB NOT NULL,
  "currentNodeId" VARCHAR(64) NOT NULL,
  "step" INTEGER NOT NULL DEFAULT 0,
  "messageId" VARCHAR(255),
  "requestId" VARCHAR(64),
  "status" VARCHAR(20) NOT NULL,
  "lastInboundId" VARCHAR(255),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AutomationSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AutomationSession_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AutomationSession_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "AutomationFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AutomationSession_instanceId_remoteJid_key" ON "AutomationSession"("instanceId", "remoteJid");
CREATE UNIQUE INDEX "AutomationSession_instanceId_requestId_key" ON "AutomationSession"("instanceId", "requestId");
CREATE INDEX "AutomationSession_flowId_status_idx" ON "AutomationSession"("flowId", "status");
