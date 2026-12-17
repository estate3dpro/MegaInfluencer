CREATE TABLE "SocialThreadWorkspace" (
  "id" TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "instagramConversationId" TEXT REFERENCES "InstagramDirectConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "facebookConversationId" TEXT REFERENCES "FacebookConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "contactName" TEXT,
  "tags" TEXT[] NOT NULL,
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  "assignedToSelf" BOOLEAN NOT NULL DEFAULT false,
  "lastReadAt" TIMESTAMP(3),
  CONSTRAINT "SocialThreadWorkspace_channel_check" CHECK (num_nonnulls("instagramConversationId", "facebookConversationId") = 1)
);
CREATE UNIQUE INDEX "SocialThreadWorkspace_ownerId_instagramConversationId_key" ON "SocialThreadWorkspace"("ownerId", "instagramConversationId");
CREATE UNIQUE INDEX "SocialThreadWorkspace_ownerId_facebookConversationId_key" ON "SocialThreadWorkspace"("ownerId", "facebookConversationId");

CREATE TABLE "SocialThreadNote" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "SocialThreadWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SocialThreadNote_workspaceId_createdAt_idx" ON "SocialThreadNote"("workspaceId", "createdAt");

CREATE TABLE "SocialSavedReply" (
  "id" TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SocialSavedReply_ownerId_createdAt_idx" ON "SocialSavedReply"("ownerId", "createdAt");
