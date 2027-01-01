-- @req FR-317 — scoped, expiring, rotatable service credentials on ApiAccessKey.
-- @spec ADR-133, SEC-001, SEC-006
--
-- Additive only: every column is nullable, so existing Enterprise API keys keep
-- their behaviour and no backfill is needed. The table's row security, policy
-- and grants from 20260826150000 are unchanged.
--
-- NOT APPLIED by the change that adds this file. Applying it is a separate,
-- owner-instructed operator step (ADR-057), dry run first, and it must be
-- applied BEFORE an application image that selects these columns is released.
ALTER TABLE "ApiAccessKey" ADD COLUMN IF NOT EXISTS "scopesJson" text;
ALTER TABLE "ApiAccessKey" ADD COLUMN IF NOT EXISTS "businessIdsJson" text;
ALTER TABLE "ApiAccessKey" ADD COLUMN IF NOT EXISTS "expiresAt" timestamp(3);
ALTER TABLE "ApiAccessKey" ADD COLUMN IF NOT EXISTS "createdById" text;
ALTER TABLE "ApiAccessKey" ADD COLUMN IF NOT EXISTS "replacedById" text;
