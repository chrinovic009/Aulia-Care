-- Nursing services: one NURSE role, a service assignment per nurse and the
-- care gestures recorded in each service.

-- CreateEnum
CREATE TYPE "NursingServiceCode" AS ENUM ('INTERNAL_MEDICINE', 'SURGICAL_WARD', 'PEDIATRICS', 'NEONATOLOGY', 'GYNECOLOGY', 'EMERGENCY', 'INTENSIVE_CARE', 'OPERATING_ROOM', 'RECOVERY_ROOM', 'DIALYSIS', 'ONCOLOGY', 'PSYCHIATRY', 'OUTPATIENT', 'PUBLIC_HEALTH', 'INFECTION_CONTROL', 'HEAD_NURSE', 'NURSING_DIRECTOR');

-- CreateTable
CREATE TABLE "NurseAssignment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "primaryService" "NursingServiceCode" NOT NULL,
    "reinforcementService" "NursingServiceCode",
    "reinforcementUntil" TIMESTAMP(3),
    "supervisedService" "NursingServiceCode",
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NurseAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NursingAct" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "service" "NursingServiceCode" NOT NULL,
    "actCode" TEXT NOT NULL,
    "patientId" TEXT,
    "subjectUserId" TEXT,
    "authorId" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "computed" DOUBLE PRECISION,
    "alert" BOOLEAN NOT NULL DEFAULT false,
    "alertReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NursingAct_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NurseAssignment_userId_key" ON "NurseAssignment"("userId");
CREATE INDEX "NurseAssignment_clinicId_primaryService_idx" ON "NurseAssignment"("clinicId", "primaryService");
CREATE INDEX "NursingAct_clinicId_service_performedAt_idx" ON "NursingAct"("clinicId", "service", "performedAt");
CREATE INDEX "NursingAct_clinicId_patientId_performedAt_idx" ON "NursingAct"("clinicId", "patientId", "performedAt");
CREATE INDEX "NursingAct_clinicId_authorId_performedAt_idx" ON "NursingAct"("clinicId", "authorId", "performedAt");

-- AddForeignKey
ALTER TABLE "NurseAssignment" ADD CONSTRAINT "NurseAssignment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NurseAssignment" ADD CONSTRAINT "NurseAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NursingAct" ADD CONSTRAINT "NursingAct_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingAct" ADD CONSTRAINT "NursingAct_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingAct" ADD CONSTRAINT "NursingAct_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingAct" ADD CONSTRAINT "NursingAct_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Establishment isolation: staff of the establishment only, never a patient-portal session.
ALTER TABLE "NurseAssignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NurseAssignment" FORCE ROW LEVEL SECURITY;
CREATE POLICY "NurseAssignment_tenant_isolation" ON "NurseAssignment"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE, DELETE ON "NurseAssignment" TO aulia_app;

ALTER TABLE "NursingAct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NursingAct" FORCE ROW LEVEL SECURITY;
CREATE POLICY "NursingAct_tenant_isolation" ON "NursingAct"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
-- A recorded gesture is part of the care record: it is never rewritten or erased.
GRANT SELECT, INSERT ON "NursingAct" TO aulia_app;
