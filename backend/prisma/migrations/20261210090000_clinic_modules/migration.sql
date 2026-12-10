-- Functional modules of each establishment, chosen by the platform DEV according to its size.
CREATE TABLE "ClinicModuleConfiguration" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "preset" TEXT,
    "enabledModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "configurationVersion" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClinicModuleConfiguration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClinicModuleConfiguration_clinicId_key" ON "ClinicModuleConfiguration"("clinicId");
ALTER TABLE "ClinicModuleConfiguration" ADD CONSTRAINT "ClinicModuleConfiguration_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClinicModuleConfiguration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClinicModuleConfiguration" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ClinicModuleConfiguration_tenant_isolation" ON "ClinicModuleConfiguration" USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "ClinicModuleConfiguration" TO aulia_app;
