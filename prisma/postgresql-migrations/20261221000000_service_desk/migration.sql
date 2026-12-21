CREATE TABLE "DeskDepartment" (
    "id" TEXT PRIMARY KEY, "instanceId" TEXT NOT NULL REFERENCES "Instance"("id") ON DELETE CASCADE,
    "name" VARCHAR(100) NOT NULL, "autoAssign" BOOLEAN NOT NULL DEFAULT false,
    "members" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("instanceId", "name")
);
CREATE TABLE "DeskAgent" (
    "userId" TEXT PRIMARY KEY REFERENCES "ManagerUser"("id") ON DELETE CASCADE,
    "availability" VARCHAR(20) NOT NULL DEFAULT 'away', "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "DeskTicket" (
    "id" TEXT PRIMARY KEY, "instanceId" TEXT NOT NULL REFERENCES "Instance"("id") ON DELETE CASCADE,
    "remoteJid" VARCHAR(100) NOT NULL, "departmentId" TEXT, "assigneeId" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'waiting', "stage" VARCHAR(30) NOT NULL DEFAULT 'new',
    "version" INTEGER NOT NULL DEFAULT 0,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "assignedAt" TIMESTAMP(3),
    "firstResponseAt" TIMESTAMP(3), "closedAt" TIMESTAMP(3),
    "pinned" BOOLEAN NOT NULL DEFAULT false, "archived" BOOLEAN NOT NULL DEFAULT false,
    "muted" BOOLEAN NOT NULL DEFAULT false, "satisfaction" INTEGER, "customFields" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL, UNIQUE ("instanceId", "remoteJid"),
    CHECK ("status" IN ('waiting','active','closed')),
    CHECK ("satisfaction" IS NULL OR "satisfaction" BETWEEN 1 AND 5)
);
CREATE INDEX "DeskTicket_instanceId_status_openedAt_idx" ON "DeskTicket"("instanceId", "status", "openedAt");
CREATE INDEX "DeskTicket_instanceId_assigneeId_status_idx" ON "DeskTicket"("instanceId", "assigneeId", "status");
CREATE TABLE "DeskEvent" (
    "id" TEXT PRIMARY KEY, "ticketId" TEXT NOT NULL REFERENCES "DeskTicket"("id") ON DELETE CASCADE,
    "actorId" TEXT, "kind" VARCHAR(30) NOT NULL, "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DeskEvent_ticketId_createdAt_idx" ON "DeskEvent"("ticketId", "createdAt");
CREATE TABLE "DeskTask" (
    "id" TEXT PRIMARY KEY, "instanceId" TEXT NOT NULL REFERENCES "Instance"("id") ON DELETE CASCADE,
    "remoteJid" VARCHAR(100) NOT NULL, "creatorId" TEXT, "kind" VARCHAR(20) NOT NULL,
    "body" TEXT NOT NULL, "dueAt" TIMESTAMP(3) NOT NULL, "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "error" VARCHAR(500), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "DeskTask_status_dueAt_idx" ON "DeskTask"("status", "dueAt");
CREATE INDEX "DeskTask_instanceId_remoteJid_idx" ON "DeskTask"("instanceId", "remoteJid");
CREATE TABLE "DeskMessageMark" (
    "id" TEXT PRIMARY KEY, "instanceId" TEXT NOT NULL REFERENCES "Instance"("id") ON DELETE CASCADE,
    "remoteJid" VARCHAR(100) NOT NULL, "keyId" VARCHAR(100) NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false, "favorite" BOOLEAN NOT NULL DEFAULT false,
    UNIQUE ("instanceId", "remoteJid", "keyId")
);

ALTER TABLE "Setting" ADD COLUMN "officeExceptions" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "AutomationRevision" (
  "id" TEXT PRIMARY KEY, "flowId" TEXT NOT NULL REFERENCES "AutomationFlow"("id") ON DELETE CASCADE,
  "name" VARCHAR(120) NOT NULL, "definition" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AutomationRevision_flowId_createdAt_idx" ON "AutomationRevision"("flowId", "createdAt");
