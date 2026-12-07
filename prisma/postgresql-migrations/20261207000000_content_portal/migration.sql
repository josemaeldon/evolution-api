CREATE TABLE "ContentPortal" (
  "id" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "description" VARCHAR(1000) NOT NULL DEFAULT '',
  "published" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContentPortal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ContentPortal_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "Instance"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ContentPortal_instanceId_key" ON "ContentPortal"("instanceId");
CREATE TABLE "PortalCard" (
  "id" TEXT NOT NULL,
  "portalId" TEXT NOT NULL,
  "category" VARCHAR(20) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT NOT NULL,
  "eventDate" VARCHAR(16),
  "location" VARCHAR(200),
  "imageUrl" VARCHAR(2048),
  "linkUrl" VARCHAR(2048),
  "published" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PortalCard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PortalCard_portalId_fkey" FOREIGN KEY ("portalId") REFERENCES "ContentPortal"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PortalCard_portalId_published_position_idx" ON "PortalCard"("portalId", "published", "position");
