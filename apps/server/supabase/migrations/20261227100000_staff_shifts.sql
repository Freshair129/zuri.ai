-- @req FR-315, FR-316 — shift schedule, live board and manager-entered time punches.
-- @spec ADR-132; ADR-057
-- @tested tests/unit/shifts/shifts-migration.test.js
--
-- Additive and idempotent: new tables only, no existing table or row is changed.
-- APPLY AFTER 20261226120000 and BEFORE DEPLOYING THE CODE. NOT APPLIED by the
-- change that writes it — an owner-instructed operator step (ADR-057).

BEGIN;

CREATE TABLE IF NOT EXISTS "ShiftPolicy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Bangkok',
    "graceMinutes" INTEGER NOT NULL DEFAULT 5,
    "earlyClockInMinutes" INTEGER NOT NULL DEFAULT 15,
    "endingSoonMinutes" INTEGER NOT NULL DEFAULT 30,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ShiftPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "StaffWorkProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "term" TEXT NOT NULL DEFAULT 'REGULAR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "StaffWorkProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WorkPosition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WorkPosition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ShiftTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "positionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ShiftTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Shift" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "workDate" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "employmentId" TEXT,
    "personId" TEXT,
    "positionId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'PLANNED',
    "coversPersonId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TimePunch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "employmentId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedByPersonId" TEXT,
    "replacesId" TEXT,
    "requestKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimePunch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ShiftPolicy_branchId_key" ON "ShiftPolicy"("branchId");

CREATE INDEX IF NOT EXISTS "ShiftPolicy_businessId_idx" ON "ShiftPolicy"("businessId");

CREATE INDEX IF NOT EXISTS "StaffWorkProfile_personId_idx" ON "StaffWorkProfile"("personId");

CREATE UNIQUE INDEX IF NOT EXISTS "StaffWorkProfile_businessId_personId_key" ON "StaffWorkProfile"("businessId", "personId");

CREATE UNIQUE INDEX IF NOT EXISTS "WorkPosition_businessId_name_key" ON "WorkPosition"("businessId", "name");

CREATE INDEX IF NOT EXISTS "ShiftTemplate_businessId_idx" ON "ShiftTemplate"("businessId");

CREATE INDEX IF NOT EXISTS "ShiftTemplate_positionId_idx" ON "ShiftTemplate"("positionId");

CREATE UNIQUE INDEX IF NOT EXISTS "ShiftTemplate_branchId_name_key" ON "ShiftTemplate"("branchId", "name");

CREATE INDEX IF NOT EXISTS "Shift_businessId_personId_startAt_idx" ON "Shift"("businessId", "personId", "startAt");

CREATE INDEX IF NOT EXISTS "Shift_branchId_workDate_idx" ON "Shift"("branchId", "workDate");

CREATE INDEX IF NOT EXISTS "Shift_branchId_endAt_idx" ON "Shift"("branchId", "endAt");

CREATE INDEX IF NOT EXISTS "Shift_employmentId_idx" ON "Shift"("employmentId");

CREATE INDEX IF NOT EXISTS "Shift_positionId_idx" ON "Shift"("positionId");

CREATE UNIQUE INDEX IF NOT EXISTS "TimePunch_replacesId_key" ON "TimePunch"("replacesId");

CREATE INDEX IF NOT EXISTS "TimePunch_shiftId_idx" ON "TimePunch"("shiftId");

CREATE INDEX IF NOT EXISTS "TimePunch_branchId_at_idx" ON "TimePunch"("branchId", "at");

CREATE INDEX IF NOT EXISTS "TimePunch_personId_at_idx" ON "TimePunch"("personId", "at");

CREATE INDEX IF NOT EXISTS "TimePunch_employmentId_idx" ON "TimePunch"("employmentId");

CREATE UNIQUE INDEX IF NOT EXISTS "TimePunch_businessId_requestKey_key" ON "TimePunch"("businessId", "requestKey");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ShiftPolicy_businessId_fkey' AND conrelid = '"ShiftPolicy"'::regclass) THEN
    ALTER TABLE "ShiftPolicy" ADD CONSTRAINT "ShiftPolicy_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ShiftPolicy_branchId_fkey' AND conrelid = '"ShiftPolicy"'::regclass) THEN
    ALTER TABLE "ShiftPolicy" ADD CONSTRAINT "ShiftPolicy_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffWorkProfile_businessId_fkey' AND conrelid = '"StaffWorkProfile"'::regclass) THEN
    ALTER TABLE "StaffWorkProfile" ADD CONSTRAINT "StaffWorkProfile_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffWorkProfile_personId_fkey' AND conrelid = '"StaffWorkProfile"'::regclass) THEN
    ALTER TABLE "StaffWorkProfile" ADD CONSTRAINT "StaffWorkProfile_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkPosition_businessId_fkey' AND conrelid = '"WorkPosition"'::regclass) THEN
    ALTER TABLE "WorkPosition" ADD CONSTRAINT "WorkPosition_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ShiftTemplate_businessId_fkey' AND conrelid = '"ShiftTemplate"'::regclass) THEN
    ALTER TABLE "ShiftTemplate" ADD CONSTRAINT "ShiftTemplate_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ShiftTemplate_branchId_fkey' AND conrelid = '"ShiftTemplate"'::regclass) THEN
    ALTER TABLE "ShiftTemplate" ADD CONSTRAINT "ShiftTemplate_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ShiftTemplate_positionId_fkey' AND conrelid = '"ShiftTemplate"'::regclass) THEN
    ALTER TABLE "ShiftTemplate" ADD CONSTRAINT "ShiftTemplate_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "WorkPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shift_businessId_fkey' AND conrelid = '"Shift"'::regclass) THEN
    ALTER TABLE "Shift" ADD CONSTRAINT "Shift_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shift_branchId_fkey' AND conrelid = '"Shift"'::regclass) THEN
    ALTER TABLE "Shift" ADD CONSTRAINT "Shift_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shift_personId_fkey' AND conrelid = '"Shift"'::regclass) THEN
    ALTER TABLE "Shift" ADD CONSTRAINT "Shift_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shift_employmentId_fkey' AND conrelid = '"Shift"'::regclass) THEN
    ALTER TABLE "Shift" ADD CONSTRAINT "Shift_employmentId_fkey" FOREIGN KEY ("employmentId") REFERENCES "Employment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shift_positionId_fkey' AND conrelid = '"Shift"'::regclass) THEN
    ALTER TABLE "Shift" ADD CONSTRAINT "Shift_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "WorkPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_businessId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_branchId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_shiftId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_personId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_employmentId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_employmentId_fkey" FOREIGN KEY ("employmentId") REFERENCES "Employment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TimePunch_replacesId_fkey' AND conrelid = '"TimePunch"'::regclass) THEN
    ALTER TABLE "TimePunch" ADD CONSTRAINT "TimePunch_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "TimePunch"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
  END IF;
END $$;

DO $$
DECLARE
  target TEXT;
BEGIN
  FOREACH target IN ARRAY ARRAY['ShiftPolicy', 'StaffWorkProfile', 'WorkPosition', 'ShiftTemplate', 'Shift', 'TimePunch'] LOOP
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

COMMENT ON TABLE "TimePunch" IS 'ADR-132 — time records. Append-only by the application; keep at least 2 years after the pay period is paid.';

COMMIT;
