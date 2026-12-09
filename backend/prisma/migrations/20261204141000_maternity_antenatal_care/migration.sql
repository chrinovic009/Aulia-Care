-- Maternity nurses and antenatal follow-up (CPN recentrée): opened at the
-- reception for a woman, each contact carried out by a maternity nurse.

ALTER TYPE "NursingServiceCode" ADD VALUE IF NOT EXISTS 'MATERNITY' AFTER 'GYNECOLOGY';

-- CreateEnum
CREATE TYPE "AntenatalCareStatus" AS ENUM ('ACTIVE', 'DELIVERED', 'CLOSED');
CREATE TYPE "AntenatalVisitStatus" AS ENUM ('PLANNED', 'WAITING', 'DONE');

-- CreateTable
CREATE TABLE "AntenatalCare" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "status" "AntenatalCareStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastMenstrualPeriod" TIMESTAMP(3) NOT NULL,
    "expectedDeliveryDate" TIMESTAMP(3) NOT NULL,
    "gravida" INTEGER,
    "parity" INTEGER,
    "registeredById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AntenatalCare_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AntenatalVisit" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "careId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "status" "AntenatalVisitStatus" NOT NULL DEFAULT 'PLANNED',
    "arrivedAt" TIMESTAMP(3),
    "arrivalRecordedById" TEXT,
    "nurseId" TEXT,
    "completedAt" TIMESTAMP(3),
    "gestationalWeeks" INTEGER,
    "nursingActId" TEXT,
    "dangerSigns" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "referred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AntenatalVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AntenatalCare_clinicId_status_idx" ON "AntenatalCare"("clinicId", "status");
CREATE INDEX "AntenatalCare_patientId_idx" ON "AntenatalCare"("patientId");
-- One pregnancy followed at a time per woman.
CREATE UNIQUE INDEX "AntenatalCare_one_active_per_patient" ON "AntenatalCare"("patientId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "AntenatalVisit_nursingActId_key" ON "AntenatalVisit"("nursingActId");
CREATE INDEX "AntenatalVisit_clinicId_status_idx" ON "AntenatalVisit"("clinicId", "status");
CREATE UNIQUE INDEX "AntenatalVisit_careId_number_key" ON "AntenatalVisit"("careId", "number");

-- AddForeignKey
ALTER TABLE "AntenatalCare" ADD CONSTRAINT "AntenatalCare_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalCare" ADD CONSTRAINT "AntenatalCare_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalCare" ADD CONSTRAINT "AntenatalCare_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalVisit" ADD CONSTRAINT "AntenatalVisit_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalVisit" ADD CONSTRAINT "AntenatalVisit_careId_fkey" FOREIGN KEY ("careId") REFERENCES "AntenatalCare"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalVisit" ADD CONSTRAINT "AntenatalVisit_arrivalRecordedById_fkey" FOREIGN KEY ("arrivalRecordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalVisit" ADD CONSTRAINT "AntenatalVisit_nurseId_fkey" FOREIGN KEY ("nurseId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AntenatalVisit" ADD CONSTRAINT "AntenatalVisit_nursingActId_fkey" FOREIGN KEY ("nursingActId") REFERENCES "NursingAct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Establishment isolation: staff of the establishment only, never a patient-portal session.
ALTER TABLE "AntenatalCare" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AntenatalCare" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AntenatalCare_tenant_isolation" ON "AntenatalCare"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "AntenatalCare" TO aulia_app;

ALTER TABLE "AntenatalVisit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AntenatalVisit" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AntenatalVisit_tenant_isolation" ON "AntenatalVisit"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "AntenatalVisit" TO aulia_app;
