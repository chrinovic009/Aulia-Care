-- Microbiology: cultures, isolates and antibiograms linked to laboratory request items.
CREATE TABLE "MicroCulture" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "labRequestItemId" TEXT NOT NULL, "patientId" TEXT NOT NULL, "specimenType" TEXT NOT NULL,
    "directExam" TEXT, "gramStain" TEXT, "status" TEXT NOT NULL DEFAULT 'EN_CULTURE', "inoculatedById" TEXT NOT NULL, "inoculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readById" TEXT, "readAt" TIMESTAMP(3), "conclusion" TEXT, "validatedById" TEXT, "validatedAt" TIMESTAMP(3),
    CONSTRAINT "MicroCulture_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MicroCulture_labRequestItemId_key" ON "MicroCulture"("labRequestItemId");
CREATE INDEX "MicroCulture_clinicId_status_idx" ON "MicroCulture"("clinicId", "status");
ALTER TABLE "MicroCulture" ADD CONSTRAINT "MicroCulture_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MicroCulture" ADD CONSTRAINT "MicroCulture_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MicroCulture" ADD CONSTRAINT "MicroCulture_labRequestItemId_fkey" FOREIGN KEY ("labRequestItemId") REFERENCES "LabRequestItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MicroIsolate" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "cultureId" TEXT NOT NULL, "organism" TEXT NOT NULL, "cfuPerMl" DOUBLE PRECISION, "significant" BOOLEAN,
    "susceptibility" JSONB, "flags" TEXT[] DEFAULT ARRAY[]::TEXT[], "recordedById" TEXT NOT NULL, "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MicroIsolate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MicroIsolate_cultureId_idx" ON "MicroIsolate"("cultureId");
ALTER TABLE "MicroIsolate" ADD CONSTRAINT "MicroIsolate_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MicroIsolate" ADD CONSTRAINT "MicroIsolate_cultureId_fkey" FOREIGN KEY ("cultureId") REFERENCES "MicroCulture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['MicroCulture', 'MicroIsolate'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
