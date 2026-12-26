-- @req FR-301 — POS screen lock: counter columns on "Session", one peppered PIN
-- hash per Business and Person, and the OWNER's per-Business lock setting.
-- @spec SDD-115; ADR-127; ADR-057
-- @tested tests/unit/identity/pos-screen-lock-migration.test.js
--
-- APPLY BEFORE DEPLOYING THE CODE: the code reads the new "Session" columns on
-- every sign-in and every request, so a deploy without this migration breaks all
-- sign-in. Additive and idempotent. NOT APPLIED by the change that writes it —
-- an owner-instructed operator step (ADR-057).

BEGIN;

ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "counterBusinessId" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "counterIdleSeconds" INTEGER;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "counterActivityAt" TIMESTAMP(3);
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "lockedAt" TIMESTAMP(3);
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "pinFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "counterAnchorPersonId" TEXT;
CREATE INDEX IF NOT EXISTS "Session_counterBusinessId_status_idx" ON "Session"("counterBusinessId", "status");
CREATE INDEX IF NOT EXISTS "Session_counterAnchorPersonId_status_idx" ON "Session"("counterAnchorPersonId", "status");

CREATE TABLE IF NOT EXISTS "StaffPosPin" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "personId" TEXT NOT NULL REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pinHash" TEXT NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "setByPersonId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS "StaffPosPin_businessId_personId_key" ON "StaffPosPin"("businessId", "personId");
CREATE INDEX IF NOT EXISTS "StaffPosPin_personId_idx" ON "StaffPosPin"("personId");

CREATE TABLE IF NOT EXISTS "CounterLockSetting" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "idleSeconds" INTEGER NOT NULL DEFAULT 60,
  "lockAfterSale" BOOLEAN NOT NULL DEFAULT false,
  "updatedByPersonId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS "CounterLockSetting_businessId_key" ON "CounterLockSetting"("businessId");

DO $$
DECLARE
  target TEXT;
BEGIN
  FOREACH target IN ARRAY ARRAY['StaffPosPin', 'CounterLockSetting'] LOOP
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

COMMENT ON TABLE "StaffPosPin" IS 'FR-301 — peppered scrypt hash of a staff screen-lock PIN. Credential material; excluded from backup export.';
COMMENT ON TABLE "CounterLockSetting" IS 'FR-301 — per-Business POS screen lock setting (ADR-127).';

COMMIT;
