CREATE TABLE "FacebookWebhookEvent" (
  "id" TEXT PRIMARY KEY,
  "payloadHash" TEXT NOT NULL UNIQUE,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "FacebookWebhookEvent_status_receivedAt_idx" ON "FacebookWebhookEvent"("status", "receivedAt");
