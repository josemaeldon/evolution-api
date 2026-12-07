ALTER TABLE "PortalCard" ADD COLUMN "youtubeId" VARCHAR(11);
CREATE TABLE "PortalCardImage" (
  "cardId" TEXT NOT NULL,
  "bytes" BYTEA NOT NULL,
  CONSTRAINT "PortalCardImage_pkey" PRIMARY KEY ("cardId"),
  CONSTRAINT "PortalCardImage_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "PortalCard"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
