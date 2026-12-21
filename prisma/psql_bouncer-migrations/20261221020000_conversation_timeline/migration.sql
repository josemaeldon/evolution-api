CREATE TABLE "ManagerConversationEntry" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "remoteJid" VARCHAR(100) NOT NULL,
  "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "kind" VARCHAR(20) NOT NULL,
  "ownerKey" VARCHAR(128),
  "callId" TEXT,
  "body" TEXT,
  "direction" VARCHAR(20),
  "video" BOOLEAN,
  "callStatus" VARCHAR(32),
  "acceptedAt" TIMESTAMP(3),
  "activeAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManagerConversationEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManagerConversationEntry_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ManagerConversationEntry_instanceId_callId_key" ON "ManagerConversationEntry"("instanceId", "callId");
CREATE INDEX "ManagerConversationEntry_instanceId_remoteJid_createdAt_idx" ON "ManagerConversationEntry"("instanceId", "remoteJid", "createdAt");
CREATE INDEX "ManagerConversationEntry_instanceId_ownerKey_createdAt_idx" ON "ManagerConversationEntry"("instanceId", "ownerKey", "createdAt");
CREATE INDEX "ManagerConversationEntry_aliases_idx" ON "ManagerConversationEntry" USING GIN ("aliases");
