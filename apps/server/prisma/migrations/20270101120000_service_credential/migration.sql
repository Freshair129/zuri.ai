-- FR-317: additive columns. NULL scopes keep a row an Enterprise API key.
ALTER TABLE "ApiAccessKey" ADD COLUMN "scopesJson" TEXT;
ALTER TABLE "ApiAccessKey" ADD COLUMN "businessIdsJson" TEXT;
ALTER TABLE "ApiAccessKey" ADD COLUMN "expiresAt" DATETIME;
ALTER TABLE "ApiAccessKey" ADD COLUMN "createdById" TEXT;
ALTER TABLE "ApiAccessKey" ADD COLUMN "replacedById" TEXT;
