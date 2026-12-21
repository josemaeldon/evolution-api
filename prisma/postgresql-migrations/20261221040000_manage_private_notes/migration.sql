ALTER TABLE "ManagerConversationEntry" ADD COLUMN "noteCompanyId" TEXT, ADD COLUMN "noteEditedAt" TIMESTAMP(3);
-- Preserve the author's company for legacy notes when the owner still exists.
UPDATE "ManagerConversationEntry" AS n SET "noteCompanyId" = u."companyId"
FROM "ManagerUser" AS u WHERE n."kind" = 'note' AND n."ownerKey" = 'user:' || u."id";
-- Legacy superadmin notes have no individual company owner; use the current instance assignment.
-- Deleted-user notes without a recoverable company stay unscoped (superadmin only).
UPDATE "ManagerConversationEntry" AS n SET "noteCompanyId" = i."companyId"
FROM "Instance" AS i WHERE n."kind" = 'note' AND n."ownerKey" LIKE 'key:%' AND n."instanceId" = i."id";
CREATE INDEX "ManagerConversationEntry_noteCompany_idx" ON "ManagerConversationEntry"("instanceId", "noteCompanyId", "createdAt");
