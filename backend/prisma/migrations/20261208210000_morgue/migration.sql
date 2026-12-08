-- Morgue: reception of the body, conservation, personal effects, release to the family.
CREATE TABLE "MorgueStay" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "deathRecordId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_MORGUE',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" TEXT NOT NULL,
    "compartment" TEXT,
    "conservation" TEXT,
    "belongings" TEXT,
    "notes" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "releasedToName" TEXT,
    "releasedToRelation" TEXT,
    "releasedToDocument" TEXT,
    "funeralHome" TEXT,
    "releaseNotes" TEXT,
    "invoiceId" TEXT,
    CONSTRAINT "MorgueStay_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MorgueStay_clinicId_status_idx" ON "MorgueStay"("clinicId", "status");
CREATE UNIQUE INDEX "MorgueStay_one_active_per_patient" ON "MorgueStay"("patientId") WHERE "status" = 'IN_MORGUE';
ALTER TABLE "MorgueStay" ADD CONSTRAINT "MorgueStay_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MorgueStay" ADD CONSTRAINT "MorgueStay_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MorguePolicy" (
    "clinicId" TEXT NOT NULL,
    "dailyRate" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "freeDays" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MorguePolicy_pkey" PRIMARY KEY ("clinicId")
);
ALTER TABLE "MorguePolicy" ADD CONSTRAINT "MorguePolicy_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PatientDeathRecord" ADD COLUMN "underlyingCause" TEXT,
  ADD COLUMN "contributingConditions" TEXT,
  ADD COLUMN "mannerOfDeath" TEXT,
  ADD COLUMN "placeOfDeath" TEXT,
  ADD COLUMN "autopsyRequested" BOOLEAN NOT NULL DEFAULT false;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['MorgueStay', 'MorguePolicy'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
