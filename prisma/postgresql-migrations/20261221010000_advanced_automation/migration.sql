ALTER TABLE "AutomationSession" ADD COLUMN "variables" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "AutomationExecutionEvent" (
  "id" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "nodeId" VARCHAR(64) NOT NULL,
  "step" INTEGER NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AutomationExecutionEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AutomationExecutionEvent_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "AutomationFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AutomationExecutionEvent_flowId_createdAt_idx" ON "AutomationExecutionEvent"("flowId", "createdAt");
CREATE INDEX "AutomationExecutionEvent_sessionId_step_idx" ON "AutomationExecutionEvent"("sessionId", "step");
