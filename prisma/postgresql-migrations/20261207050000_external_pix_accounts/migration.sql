CREATE TABLE "ExternalPixAccount" ("id" TEXT PRIMARY KEY, "instanceId" TEXT NOT NULL REFERENCES "Instance"("id") ON DELETE CASCADE, "provider" VARCHAR(20) NOT NULL, "accountName" VARCHAR(100) NOT NULL, "merchantName" VARCHAR(100) NOT NULL, "credential" TEXT NOT NULL, "selected" BOOLEAN NOT NULL DEFAULT false);
CREATE INDEX "ExternalPixAccount_instanceId_provider_idx" ON "ExternalPixAccount"("instanceId","provider");
CREATE UNIQUE INDEX "ExternalPixAccount_one_selected" ON "ExternalPixAccount"("instanceId","provider") WHERE "selected" = true;
CREATE TABLE "PixProviderPreference" ("instanceId" TEXT PRIMARY KEY REFERENCES "Instance"("id") ON DELETE CASCADE, "provider" VARCHAR(20) NOT NULL);
