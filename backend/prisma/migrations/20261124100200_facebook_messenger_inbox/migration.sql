ALTER TABLE "FacebookWebhookEvent"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "processedAt" TIMESTAMP(3);
CREATE INDEX "FacebookWebhookEvent_status_nextAttemptAt_idx" ON "FacebookWebhookEvent"("status", "nextAttemptAt");
DROP INDEX "FacebookWebhookEvent_status_receivedAt_idx";

CREATE TABLE "FacebookConversation" (
  "id" TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL REFERENCES "FacebookAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "participantId" TEXT NOT NULL,
  "lastMessageAt" TIMESTAMP(3) NOT NULL,
  "lastInboundAt" TIMESTAMP(3),
  "unreadCount" INTEGER NOT NULL DEFAULT 0,
  UNIQUE ("accountId", "participantId")
);
CREATE INDEX "FacebookConversation_accountId_lastMessageAt_idx" ON "FacebookConversation"("accountId", "lastMessageAt");

CREATE TYPE "FacebookMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');
CREATE TABLE "FacebookMessage" (
  "id" TEXT PRIMARY KEY,
  "conversationId" TEXT NOT NULL REFERENCES "FacebookConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "providerMessageId" TEXT NOT NULL,
  "direction" "FacebookMessageDirection" NOT NULL,
  "text" TEXT NOT NULL,
  "attachments" JSONB NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL,
  UNIQUE ("conversationId", "providerMessageId")
);
CREATE INDEX "FacebookMessage_conversationId_sentAt_idx" ON "FacebookMessage"("conversationId", "sentAt");
