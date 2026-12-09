-- Equipment and maintenance, blood bank, ambulance tracking and fares, pharmacy inventory counts.
CREATE TABLE "Equipment" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "name" TEXT NOT NULL, "category" TEXT NOT NULL, "serialNumber" TEXT, "location" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_SERVICE', "maintenanceIntervalDays" INTEGER, "lastMaintenanceAt" TIMESTAMP(3), "nextMaintenanceAt" TIMESTAMP(3),
    "supplier" TEXT, "acquiredAt" DATE, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Equipment_clinicId_status_idx" ON "Equipment"("clinicId", "status");
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MaintenanceTicket" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "equipmentId" TEXT NOT NULL, "kind" TEXT NOT NULL, "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN', "priority" TEXT NOT NULL DEFAULT 'NORMAL', "reportedById" TEXT NOT NULL, "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedTo" TEXT, "resolution" TEXT, "cost" DECIMAL(12,2), "closedById" TEXT, "closedAt" TIMESTAMP(3),
    CONSTRAINT "MaintenanceTicket_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MaintenanceTicket_clinicId_status_idx" ON "MaintenanceTicket"("clinicId", "status");
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "BloodBag" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "bagNumber" TEXT NOT NULL, "product" TEXT NOT NULL, "bloodGroup" TEXT NOT NULL, "volumeMl" INTEGER,
    "source" TEXT, "collectedAt" DATE, "expiresAt" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NULL DEFAULT 'AVAILABLE', "reservedForPatientId" TEXT,
    "receivedById" TEXT NOT NULL, "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "issuedAt" TIMESTAMP(3), "discardReason" TEXT,
    CONSTRAINT "BloodBag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BloodBag_clinicId_bagNumber_key" ON "BloodBag"("clinicId", "bagNumber");
CREATE INDEX "BloodBag_clinicId_status_idx" ON "BloodBag"("clinicId", "status");
ALTER TABLE "BloodBag" ADD CONSTRAINT "BloodBag_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AmbulancePosition" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "episodeId" TEXT NOT NULL, "lat" DOUBLE PRECISION NOT NULL, "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" DOUBLE PRECISION, "recordedById" TEXT NOT NULL, "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbulancePosition_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AmbulancePosition_episodeId_recordedAt_idx" ON "AmbulancePosition"("episodeId", "recordedAt");
ALTER TABLE "AmbulancePosition" ADD CONSTRAINT "AmbulancePosition_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AmbulanceTariff" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "baseFee" DECIMAL(12,2) NOT NULL DEFAULT 0, "perKm" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "includedKm" DOUBLE PRECISION NOT NULL DEFAULT 0, "nightSurchargePct" DOUBLE PRECISION NOT NULL DEFAULT 0, "updatedById" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbulanceTariff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AmbulanceTariff_clinicId_key" ON "AmbulanceTariff"("clinicId");
ALTER TABLE "AmbulanceTariff" ADD CONSTRAINT "AmbulanceTariff_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryCount" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'OPEN', "note" TEXT, "startedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "validatedById" TEXT, "validatedAt" TIMESTAMP(3),
    CONSTRAINT "InventoryCount_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InventoryCount_clinicId_status_idx" ON "InventoryCount"("clinicId", "status");
ALTER TABLE "InventoryCount" ADD CONSTRAINT "InventoryCount_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InventoryCountLine" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "countId" TEXT NOT NULL, "lotId" TEXT NOT NULL, "expected" INTEGER NOT NULL, "counted" INTEGER,
    "countedById" TEXT, "countedAt" TIMESTAMP(3),
    CONSTRAINT "InventoryCountLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryCountLine_countId_lotId_key" ON "InventoryCountLine"("countId", "lotId");
ALTER TABLE "InventoryCountLine" ADD CONSTRAINT "InventoryCountLine_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryCountLine" ADD CONSTRAINT "InventoryCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "InventoryCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryCountLine" ADD CONSTRAINT "InventoryCountLine_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "StockLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['Equipment', 'MaintenanceTicket', 'BloodBag', 'AmbulancePosition', 'AmbulanceTariff', 'InventoryCount', 'InventoryCountLine'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
