-- SNIS / DHIS2 export settings of an establishment (organisation unit and data element mapping).
CREATE TABLE "SnisSetting" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "orgUnit" TEXT,
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SnisSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SnisSetting_clinicId_key" ON "SnisSetting"("clinicId");
ALTER TABLE "SnisSetting" ADD CONSTRAINT "SnisSetting_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SnisSetting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SnisSetting" FORCE ROW LEVEL SECURITY;
CREATE POLICY "SnisSetting_tenant_isolation" ON "SnisSetting" USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "SnisSetting" TO aulia_app;
