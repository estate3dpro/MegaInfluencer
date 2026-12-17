CREATE TABLE "FacebookAccount" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pageId" TEXT NOT NULL UNIQUE,
  "pageName" TEXT NOT NULL,
  "encryptedToken" TEXT,
  "scopes" TEXT[] NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'CONNECTING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "FacebookAccount_organizationId_status_idx" ON "FacebookAccount"("organizationId", "status");

CREATE TABLE "FacebookOAuthState" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "stateHash" TEXT NOT NULL UNIQUE,
  "selectionHash" TEXT UNIQUE,
  "encryptedUserToken" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "FacebookOAuthState_expiresAt_idx" ON "FacebookOAuthState"("expiresAt");
