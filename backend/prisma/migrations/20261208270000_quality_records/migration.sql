-- Scored clinical and safety records (nursing scales, lab QC, surgical counts, sterilization, infections, waste, dialysis, imaging dose, diets).
CREATE TABLE "QualityRecord" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "patientId" TEXT,
    "refId" TEXT,
    "data" JSONB NOT NULL,
    "score" DOUBLE PRECISION,
    "level" TEXT,
    "alert" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    CONSTRAINT "QualityRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QualityRecord_clinicId_kind_recordedAt_idx" ON "QualityRecord"("clinicId", "kind", "recordedAt");
CREATE INDEX "QualityRecord_patientId_kind_idx" ON "QualityRecord"("patientId", "kind");
CREATE INDEX "QualityRecord_clinicId_alert_idx" ON "QualityRecord"("clinicId", "alert");
ALTER TABLE "QualityRecord" ADD CONSTRAINT "QualityRecord_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QualityRecord" ADD CONSTRAINT "QualityRecord_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QualityRecord" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QualityRecord" FORCE ROW LEVEL SECURITY;
CREATE POLICY "QualityRecord_tenant_isolation" ON "QualityRecord" USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "QualityRecord" TO aulia_app;
