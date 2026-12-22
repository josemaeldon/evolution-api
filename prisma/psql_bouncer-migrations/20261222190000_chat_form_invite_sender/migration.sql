ALTER TABLE "ChatFormInvite" ADD COLUMN "senderUserId" TEXT;
CREATE INDEX "ChatFormInvite_senderUserId_createdAt_idx" ON "ChatFormInvite"("senderUserId", "createdAt");
ALTER TABLE "ChatFormInvite" ADD CONSTRAINT "ChatFormInvite_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "ManagerUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
