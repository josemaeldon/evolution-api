ALTER TABLE "SicoobPixConfig" ADD COLUMN "id" TEXT, ADD COLUMN "accountName" VARCHAR(100) NOT NULL DEFAULT 'Conta principal', ADD COLUMN "selected" BOOLEAN NOT NULL DEFAULT false;
UPDATE "SicoobPixConfig" SET "id" = "instanceId", "selected" = true;
ALTER TABLE "SicoobPixConfig" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "SicoobPixConfig" DROP CONSTRAINT "SicoobPixConfig_pkey", ADD CONSTRAINT "SicoobPixConfig_pkey" PRIMARY KEY ("id");
CREATE INDEX "SicoobPixConfig_instanceId_idx" ON "SicoobPixConfig"("instanceId");
CREATE UNIQUE INDEX "SicoobPixConfig_one_selected" ON "SicoobPixConfig"("instanceId") WHERE "selected" = true;
ALTER TABLE "PixPaymentLink" ADD COLUMN "accountId" TEXT;
UPDATE "PixPaymentLink" SET "accountId" = "instanceId" WHERE "provider" = 'sicoob';
