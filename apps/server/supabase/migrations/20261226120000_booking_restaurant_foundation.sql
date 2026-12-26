-- @req FR-309 — booking, floor, seating, staff-on-duty and queue display tables of
-- the restaurant bundle phase 1.
-- @spec ADR-130; ADR-057
-- @tested tests/unit/booking/booking-migration.test.js
--
-- Additive and idempotent: new tables only, no existing table or row is changed.
-- APPLY BEFORE DEPLOYING THE CODE. NOT APPLIED by the change that writes it —
-- an owner-instructed operator step (ADR-057).

BEGIN;

CREATE TABLE IF NOT EXISTS "BookableResource" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "parentResourceId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "seatsPerUnit" INTEGER NOT NULL DEFAULT 0,
    "maxExtraSeats" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "BookableResource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ResourceAllocation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "holderType" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ResourceAllocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ResourceBlock" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "createdByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ResourceBlock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ServiceHours" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "weekday" INTEGER,
    "serviceDay" TEXT,
    "opensMinute" INTEGER NOT NULL DEFAULT 0,
    "closesMinute" INTEGER NOT NULL DEFAULT 1440,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ServiceHours_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Reservation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactPhone" TEXT,
    "partySize" INTEGER NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "source" TEXT NOT NULL DEFAULT 'STAFF',
    "note" TEXT,
    "customerId" TEXT,
    "salesOrderId" TEXT,
    "flaggedAt" TIMESTAMP(3),
    "flagReason" TEXT,
    "createdByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QueueTicket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "serviceDay" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "partySize" INTEGER NOT NULL,
    "callingName" TEXT NOT NULL,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "publicTokenHash" TEXT,
    "calledAt" TIMESTAMP(3),
    "seatedAt" TIMESTAMP(3),
    "createdByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "QueueTicket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FloorPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publishedVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FloorPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FloorPlanVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "publishedByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FloorPlanVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Floor" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "widthCm" INTEGER NOT NULL,
    "heightCm" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Floor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FloorLayer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SYSTEM',
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FloorLayer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FloorElement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "floorKey" TEXT NOT NULL,
    "layerKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "w" INTEGER NOT NULL,
    "h" INTEGER NOT NULL,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "heightCm" INTEGER,
    "styleJson" TEXT NOT NULL DEFAULT '{}',
    "resourceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FloorElement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TableSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "partyName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedEndAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "reservationId" TEXT,
    "queueTicketId" TEXT,
    "openedByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "TableSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FloorStaffAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "serviceDay" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "resourceId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "createdByPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FloorStaffAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DisplayDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'QUEUE_DISPLAY',
    "tokenHash" TEXT,
    "pairingCodeHash" TEXT,
    "pairingExpiresAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "DisplayDevice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BookableResource_businessId_idx" ON "BookableResource"("businessId");
CREATE INDEX IF NOT EXISTS "BookableResource_parentResourceId_idx" ON "BookableResource"("parentResourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "BookableResource_branchId_code_key" ON "BookableResource"("branchId", "code");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_resourceId_startAt_idx" ON "ResourceAllocation"("resourceId", "startAt");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_holderType_holderId_idx" ON "ResourceAllocation"("holderType", "holderId");
CREATE INDEX IF NOT EXISTS "ResourceAllocation_branchId_startAt_idx" ON "ResourceAllocation"("branchId", "startAt");
CREATE INDEX IF NOT EXISTS "ResourceBlock_resourceId_startAt_idx" ON "ResourceBlock"("resourceId", "startAt");
CREATE INDEX IF NOT EXISTS "ResourceBlock_branchId_idx" ON "ResourceBlock"("branchId");
CREATE INDEX IF NOT EXISTS "ServiceHours_branchId_idx" ON "ServiceHours"("branchId");
CREATE INDEX IF NOT EXISTS "Reservation_branchId_startAt_idx" ON "Reservation"("branchId", "startAt");
CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_businessId_code_key" ON "Reservation"("businessId", "code");
CREATE UNIQUE INDEX IF NOT EXISTS "QueueTicket_publicTokenHash_key" ON "QueueTicket"("publicTokenHash");
CREATE INDEX IF NOT EXISTS "QueueTicket_businessId_idx" ON "QueueTicket"("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "QueueTicket_branchId_serviceDay_number_key" ON "QueueTicket"("branchId", "serviceDay", "number");
CREATE INDEX IF NOT EXISTS "FloorPlan_businessId_idx" ON "FloorPlan"("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "FloorPlan_branchId_name_key" ON "FloorPlan"("branchId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "FloorPlanVersion_planId_number_key" ON "FloorPlanVersion"("planId", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "Floor_versionId_stableKey_key" ON "Floor"("versionId", "stableKey");
CREATE UNIQUE INDEX IF NOT EXISTS "FloorLayer_versionId_stableKey_key" ON "FloorLayer"("versionId", "stableKey");
CREATE INDEX IF NOT EXISTS "FloorElement_resourceId_idx" ON "FloorElement"("resourceId");
CREATE UNIQUE INDEX IF NOT EXISTS "FloorElement_versionId_stableKey_key" ON "FloorElement"("versionId", "stableKey");
CREATE INDEX IF NOT EXISTS "TableSession_branchId_status_idx" ON "TableSession"("branchId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "TableSession_businessId_code_key" ON "TableSession"("businessId", "code");
CREATE INDEX IF NOT EXISTS "FloorStaffAssignment_branchId_serviceDay_idx" ON "FloorStaffAssignment"("branchId", "serviceDay");
CREATE INDEX IF NOT EXISTS "FloorStaffAssignment_resourceId_idx" ON "FloorStaffAssignment"("resourceId");
CREATE INDEX IF NOT EXISTS "FloorStaffAssignment_personId_idx" ON "FloorStaffAssignment"("personId");
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayDevice_tokenHash_key" ON "DisplayDevice"("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayDevice_pairingCodeHash_key" ON "DisplayDevice"("pairingCodeHash");
CREATE INDEX IF NOT EXISTS "DisplayDevice_businessId_idx" ON "DisplayDevice"("businessId");
CREATE INDEX IF NOT EXISTS "DisplayDevice_branchId_idx" ON "DisplayDevice"("branchId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BookableResource_businessId_fkey' AND conrelid = '"BookableResource"'::regclass) THEN
    ALTER TABLE "BookableResource" ADD CONSTRAINT "BookableResource_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BookableResource_branchId_fkey' AND conrelid = '"BookableResource"'::regclass) THEN
    ALTER TABLE "BookableResource" ADD CONSTRAINT "BookableResource_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BookableResource_parentResourceId_fkey' AND conrelid = '"BookableResource"'::regclass) THEN
    ALTER TABLE "BookableResource" ADD CONSTRAINT "BookableResource_parentResourceId_fkey" FOREIGN KEY ("parentResourceId") REFERENCES "BookableResource"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceAllocation_resourceId_fkey' AND conrelid = '"ResourceAllocation"'::regclass) THEN
    ALTER TABLE "ResourceAllocation" ADD CONSTRAINT "ResourceAllocation_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "BookableResource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ResourceBlock_resourceId_fkey' AND conrelid = '"ResourceBlock"'::regclass) THEN
    ALTER TABLE "ResourceBlock" ADD CONSTRAINT "ResourceBlock_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "BookableResource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ServiceHours_businessId_fkey' AND conrelid = '"ServiceHours"'::regclass) THEN
    ALTER TABLE "ServiceHours" ADD CONSTRAINT "ServiceHours_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ServiceHours_branchId_fkey' AND conrelid = '"ServiceHours"'::regclass) THEN
    ALTER TABLE "ServiceHours" ADD CONSTRAINT "ServiceHours_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Reservation_businessId_fkey' AND conrelid = '"Reservation"'::regclass) THEN
    ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Reservation_branchId_fkey' AND conrelid = '"Reservation"'::regclass) THEN
    ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'QueueTicket_businessId_fkey' AND conrelid = '"QueueTicket"'::regclass) THEN
    ALTER TABLE "QueueTicket" ADD CONSTRAINT "QueueTicket_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'QueueTicket_branchId_fkey' AND conrelid = '"QueueTicket"'::regclass) THEN
    ALTER TABLE "QueueTicket" ADD CONSTRAINT "QueueTicket_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorPlan_businessId_fkey' AND conrelid = '"FloorPlan"'::regclass) THEN
    ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorPlan_branchId_fkey' AND conrelid = '"FloorPlan"'::regclass) THEN
    ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorPlanVersion_planId_fkey' AND conrelid = '"FloorPlanVersion"'::regclass) THEN
    ALTER TABLE "FloorPlanVersion" ADD CONSTRAINT "FloorPlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "FloorPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Floor_versionId_fkey' AND conrelid = '"Floor"'::regclass) THEN
    ALTER TABLE "Floor" ADD CONSTRAINT "Floor_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "FloorPlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorLayer_versionId_fkey' AND conrelid = '"FloorLayer"'::regclass) THEN
    ALTER TABLE "FloorLayer" ADD CONSTRAINT "FloorLayer_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "FloorPlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorElement_versionId_fkey' AND conrelid = '"FloorElement"'::regclass) THEN
    ALTER TABLE "FloorElement" ADD CONSTRAINT "FloorElement_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "FloorPlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TableSession_businessId_fkey' AND conrelid = '"TableSession"'::regclass) THEN
    ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TableSession_branchId_fkey' AND conrelid = '"TableSession"'::regclass) THEN
    ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorStaffAssignment_resourceId_fkey' AND conrelid = '"FloorStaffAssignment"'::regclass) THEN
    ALTER TABLE "FloorStaffAssignment" ADD CONSTRAINT "FloorStaffAssignment_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "BookableResource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FloorStaffAssignment_personId_fkey' AND conrelid = '"FloorStaffAssignment"'::regclass) THEN
    ALTER TABLE "FloorStaffAssignment" ADD CONSTRAINT "FloorStaffAssignment_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DisplayDevice_businessId_fkey' AND conrelid = '"DisplayDevice"'::regclass) THEN
    ALTER TABLE "DisplayDevice" ADD CONSTRAINT "DisplayDevice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DisplayDevice_branchId_fkey' AND conrelid = '"DisplayDevice"'::regclass) THEN
    ALTER TABLE "DisplayDevice" ADD CONSTRAINT "DisplayDevice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
DECLARE
  target TEXT;
BEGIN
  FOREACH target IN ARRAY ARRAY['BookableResource', 'ResourceAllocation', 'ResourceBlock', 'ServiceHours', 'Reservation', 'QueueTicket', 'FloorPlan', 'FloorPlanVersion', 'Floor', 'FloorLayer', 'FloorElement', 'TableSession', 'FloorStaffAssignment', 'DisplayDevice'] LOOP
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

COMMENT ON TABLE "DisplayDevice" IS 'ADR-130 — queue display pairing. Credential hashes only; excluded from backup export.';

COMMIT;
