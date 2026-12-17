ALTER TABLE "InstagramAutomation"
  ADD COLUMN "affiliateLinkId" TEXT,
  ADD CONSTRAINT "InstagramAutomation_affiliateLinkId_fkey"
  FOREIGN KEY ("affiliateLinkId") REFERENCES "AffiliateLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "InstagramAutomation_affiliateLinkId_key" ON "InstagramAutomation"("affiliateLinkId");
