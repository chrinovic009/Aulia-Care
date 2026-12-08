-- Hospital stay billing (price per night of each hospitalization room) and
-- recurring care rounds (care plan of the physician, labour watch, emergency
-- reassessment).

ALTER TABLE "Room" ADD COLUMN "dailyRate" DECIMAL(12,2);

CREATE TYPE "HospitalizationChargeKind" AS ENUM ('INTERIM', 'FINAL');
CREATE TYPE "CareRoundStatus" AS ENUM ('DONE', 'PROBLEM', 'MISSED');

CREATE TABLE "HospitalizationCharge" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "hospitalizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" "HospitalizationChargeKind" NOT NULL,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3) NOT NULL,
    "nights" INTEGER NOT NULL,
    "dailyRate" DECIMAL(12,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "roomLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HospitalizationCharge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CareSchedule" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "hospitalizationId" TEXT,
    "service" "NursingServiceCode",
    "actService" "NursingServiceCode",
    "actCode" TEXT,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "intervalMinutes" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "source" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "stoppedById" TEXT,
    "stopReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CareRoundRecord" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "CareRoundStatus" NOT NULL,
    "note" TEXT,
    "nursingActId" TEXT,
    "performedById" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareRoundRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HospitalizationCharge_hospitalizationId_toAt_idx" ON "HospitalizationCharge"("hospitalizationId", "toAt");
CREATE INDEX "CareSchedule_clinicId_stoppedAt_idx" ON "CareSchedule"("clinicId", "stoppedAt");
CREATE INDEX "CareSchedule_hospitalizationId_idx" ON "CareSchedule"("hospitalizationId");
CREATE INDEX "CareSchedule_patientId_idx" ON "CareSchedule"("patientId");
CREATE UNIQUE INDEX "CareRoundRecord_scheduleId_dueAt_key" ON "CareRoundRecord"("scheduleId", "dueAt");

ALTER TABLE "HospitalizationCharge" ADD CONSTRAINT "HospitalizationCharge_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HospitalizationCharge" ADD CONSTRAINT "HospitalizationCharge_hospitalizationId_fkey" FOREIGN KEY ("hospitalizationId") REFERENCES "Hospitalization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareSchedule" ADD CONSTRAINT "CareSchedule_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareSchedule" ADD CONSTRAINT "CareSchedule_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareSchedule" ADD CONSTRAINT "CareSchedule_hospitalizationId_fkey" FOREIGN KEY ("hospitalizationId") REFERENCES "Hospitalization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareRoundRecord" ADD CONSTRAINT "CareRoundRecord_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareRoundRecord" ADD CONSTRAINT "CareRoundRecord_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "CareSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Establishment isolation: staff of the establishment only, never a patient-portal session.
ALTER TABLE "HospitalizationCharge" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HospitalizationCharge" FORCE ROW LEVEL SECURITY;
CREATE POLICY "HospitalizationCharge_tenant_isolation" ON "HospitalizationCharge"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
-- A billed period is never rewritten.
GRANT SELECT, INSERT ON "HospitalizationCharge" TO aulia_app;

ALTER TABLE "CareSchedule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CareSchedule" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CareSchedule_tenant_isolation" ON "CareSchedule"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "CareSchedule" TO aulia_app;

ALTER TABLE "CareRoundRecord" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CareRoundRecord" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CareRoundRecord_tenant_isolation" ON "CareRoundRecord"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
-- An attested round is never modified.
GRANT SELECT, INSERT ON "CareRoundRecord" TO aulia_app;
