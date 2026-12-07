CREATE TABLE "PortalBrandImage" (
  "portalId" TEXT NOT NULL,
  "kind" VARCHAR(10) NOT NULL,
  "bytes" BYTEA NOT NULL,
  CONSTRAINT "PortalBrandImage_pkey" PRIMARY KEY ("portalId", "kind"),
  CONSTRAINT "PortalBrandImage_portalId_fkey" FOREIGN KEY ("portalId") REFERENCES "ContentPortal"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
