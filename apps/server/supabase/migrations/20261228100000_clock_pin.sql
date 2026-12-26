-- @req FR-316 — venue clock tablet, one-time activation code and the clock-only
--   mark on StaffPosPin; a tablet punch has no reason.
-- @spec ADR-132, ADR-127; ADR-057
-- @tested tests/unit/shifts/clock-pin-migration.test.js
--
-- Additive and idempotent: two new tables, three new StaffPosPin columns with
-- defaults, and TimePunch.reason becomes optional. No existing row is changed.
-- APPLY AFTER 20261227100000 and BEFORE DEPLOYING THE CODE. NOT APPLIED by the
-- change that writes it — an owner-instructed operator step (ADR-057).

BEGIN;

ALTER TABLE "StaffPosPin" ADD COLUMN IF NOT EXISTS "clockOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StaffPosPin" ADD COLUMN IF NOT EXISTS "clockDayKey" TEXT;
ALTER TABLE "StaffPosPin" ADD COLUMN IF NOT EXISTS "clockDayFailures" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "TimePunch" ALTER COLUMN "reason" DROP NOT NULL;

CREATE TABLE IF NOT EXISTS "ClockDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT,
    "enrolledByPersonId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "failStreak" INTEGER NOT NULL DEFAULT 0,
    "pausedUntil" TIMESTAMP(3),
    "dayKey" TEXT,
    "dayFailures" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ClockDevice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StaffPinActivation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "codeHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "issuedByPersonId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffPinActivation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClockDevice_tokenHash_key" ON "ClockDevice"("tokenHash");

CREATE INDEX IF NOT EXISTS "ClockDevice_businessId_idx" ON "ClockDevice"("businessId");

CREATE INDEX IF NOT EXISTS "ClockDevice_branchId_idx" ON "ClockDevice"("branchId");

CREATE UNIQUE INDEX IF NOT EXISTS "StaffPinActivation_codeHash_key" ON "StaffPinActivation"("codeHash");

CREATE INDEX IF NOT EXISTS "StaffPinActivation_personId_idx" ON "StaffPinActivation"("personId");

CREATE INDEX IF NOT EXISTS "StaffPinActivation_issuedByPersonId_idx" ON "StaffPinActivation"("issuedByPersonId");

CREATE UNIQUE INDEX IF NOT EXISTS "StaffPinActivation_businessId_personId_key" ON "StaffPinActivation"("businessId", "personId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClockDevice_businessId_fkey' AND conrelid = '"ClockDevice"'::regclass) THEN
    ALTER TABLE "ClockDevice" ADD CONSTRAINT "ClockDevice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClockDevice_branchId_fkey' AND conrelid = '"ClockDevice"'::regclass) THEN
    ALTER TABLE "ClockDevice" ADD CONSTRAINT "ClockDevice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffPinActivation_businessId_fkey' AND conrelid = '"StaffPinActivation"'::regclass) THEN
    ALTER TABLE "StaffPinActivation" ADD CONSTRAINT "StaffPinActivation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffPinActivation_personId_fkey' AND conrelid = '"StaffPinActivation"'::regclass) THEN
    ALTER TABLE "StaffPinActivation" ADD CONSTRAINT "StaffPinActivation_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
DECLARE
  target TEXT;
BEGIN
  FOREACH target IN ARRAY ARRAY['ClockDevice', 'StaffPinActivation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', target);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = target AND policyname = 'zuri_app_runtime_all'
    ) THEN
      EXECUTE format('CREATE POLICY zuri_app_runtime_all ON %I FOR ALL TO zuri_app_runtime, zuri_web_login USING (true) WITH CHECK (true)', target);
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE %I FROM public, anon, authenticated, service_role', target);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO zuri_app_runtime, zuri_web_login', target);
  END LOOP;
END $$;

COMMIT;
