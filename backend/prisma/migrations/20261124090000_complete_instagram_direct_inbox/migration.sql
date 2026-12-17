ALTER TABLE "InstagramDirectConversation"
  ALTER COLUMN "influencerId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "tenantId" TEXT,
  ADD COLUMN IF NOT EXISTS "windowExpiresAt" TIMESTAMP(3);

ALTER TABLE "InstagramDirectMessage"
  ADD COLUMN IF NOT EXISTS "mediaUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "mediaType" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "InstagramDirectConversation_creator_account_participant_key"
  ON "InstagramDirectConversation"("influencerId", "instagramAccountId", "instagramParticipantId");
DROP INDEX IF EXISTS "InstagramDirectConversation_influencerId_instagramParticipantId_key";
DROP INDEX IF EXISTS "InstagramDirectConversation_influencerId_instagramParticipa_key";
CREATE INDEX IF NOT EXISTS "InstagramDirectConversation_tenantId_lastMessageAt_idx"
  ON "InstagramDirectConversation"("tenantId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "InstagramDirectConversation_account_participant_idx"
  ON "InstagramDirectConversation"("instagramAccountId", "instagramParticipantId");

UPDATE "InstagramDirectConversation" AS conversation
SET "windowExpiresAt" = inbound."sentAt" + interval '24 hours'
FROM (
  SELECT "conversationId", max("sentAt") AS "sentAt"
  FROM "InstagramDirectMessage"
  WHERE "direction" = 'INBOUND'
  GROUP BY "conversationId"
) AS inbound
WHERE conversation."id" = inbound."conversationId"
  AND conversation."windowExpiresAt" IS NULL;
