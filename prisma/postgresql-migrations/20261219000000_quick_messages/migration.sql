CREATE TABLE "QuickMessage" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "title" VARCHAR(80) NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QuickMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QuickMessage_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "QuickMessage_instanceId_title_idx" ON "QuickMessage"("instanceId", "title");
