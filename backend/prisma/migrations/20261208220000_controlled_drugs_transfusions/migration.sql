-- Controlled-drug register (double signature) and transfusion traceability.
CREATE TABLE "ControlledDrug" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "form" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'unité',
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "alertBelow" DECIMAL(12,2),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ControlledDrug_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ControlledDrug_clinicId_name_form_key" ON "ControlledDrug"("clinicId", "name", "form");
ALTER TABLE "ControlledDrug" ADD CONSTRAINT "ControlledDrug_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ControlledDrugMovement" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "drugId" TEXT NOT NULL,
    "movement" TEXT NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "balanceBefore" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "patientId" TEXT,
    "prescriber" TEXT,
    "service" TEXT,
    "lot" TEXT,
    "expiry" DATE,
    "supplier" TEXT,
    "reason" TEXT,
    "performedById" TEXT NOT NULL,
    "witnessId" TEXT,
    "witnessedAt" TIMESTAMP(3),
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ControlledDrugMovement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ControlledDrugMovement_drugId_occurredAt_idx" ON "ControlledDrugMovement"("drugId", "occurredAt");
ALTER TABLE "ControlledDrugMovement" ADD CONSTRAINT "ControlledDrugMovement_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ControlledDrugMovement" ADD CONSTRAINT "ControlledDrugMovement_drugId_fkey" FOREIGN KEY ("drugId") REFERENCES "ControlledDrug"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ControlledDrugMovement" ADD CONSTRAINT "ControlledDrugMovement_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Transfusion" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "bagNumber" TEXT NOT NULL,
    "bagGroup" TEXT NOT NULL,
    "patientGroup" TEXT NOT NULL,
    "bagExpiry" DATE,
    "crossmatchDone" BOOLEAN NOT NULL DEFAULT false,
    "bedsideChecks" TEXT NOT NULL,
    "prescriber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "checkedById" TEXT NOT NULL,
    "checkConfirmedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    "volumeMl" INTEGER,
    "reaction" TEXT,
    "reactionDetails" TEXT,
    CONSTRAINT "Transfusion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Transfusion_clinicId_startedAt_idx" ON "Transfusion"("clinicId", "startedAt");
CREATE INDEX "Transfusion_patientId_idx" ON "Transfusion"("patientId");
CREATE UNIQUE INDEX "Transfusion_clinicId_bagNumber_key" ON "Transfusion"("clinicId", "bagNumber");
ALTER TABLE "Transfusion" ADD CONSTRAINT "Transfusion_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Transfusion" ADD CONSTRAINT "Transfusion_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ControlledDrug', 'ControlledDrugMovement', 'Transfusion'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
