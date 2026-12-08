-- Admission form of returning patients (validity and/or lower price, per
-- establishment) and appointments booked by a physician with a patient.

CREATE TABLE "AdmissionFichePolicy" (
    "clinicId" TEXT NOT NULL,
    "validityDays" INTEGER,
    "returningDiscountPercent" INTEGER,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdmissionFichePolicy_pkey" PRIMARY KEY ("clinicId")
);

ALTER TABLE "AdmissionFichePolicy" ADD CONSTRAINT "AdmissionFichePolicy_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AdmissionFichePolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AdmissionFichePolicy" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AdmissionFichePolicy_tenant_isolation" ON "AdmissionFichePolicy"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "AdmissionFichePolicy" TO aulia_app;

ALTER TABLE "Appointment" ADD COLUMN "physicianId" TEXT;
CREATE INDEX "Appointment_physicianId_scheduledAt_idx" ON "Appointment"("physicianId", "scheduledAt");
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_physicianId_fkey" FOREIGN KEY ("physicianId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
