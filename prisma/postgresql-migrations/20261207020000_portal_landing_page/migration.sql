ALTER TABLE "ContentPortal" ADD COLUMN "appearance" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "PortalCard" ADD COLUMN "presentation" JSONB NOT NULL DEFAULT '{}';
