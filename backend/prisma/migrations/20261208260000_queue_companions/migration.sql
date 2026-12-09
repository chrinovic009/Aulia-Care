-- Call tickets for the waiting-room display, and companions (accompagnants) of hospitalised patients.
CREATE TABLE "QueueTicket" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "service" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "patientId" TEXT,
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "counter" TEXT,
    "issuedById" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calledById" TEXT,
    "calledAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "QueueTicket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QueueTicket_clinicId_day_service_number_key" ON "QueueTicket"("clinicId", "day", "service", "number");
CREATE INDEX "QueueTicket_clinicId_day_status_idx" ON "QueueTicket"("clinicId", "day", "status");
ALTER TABLE "QueueTicket" ADD CONSTRAINT "QueueTicket_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QueueTicket" ADD CONSTRAINT "QueueTicket_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PatientCompanion" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "hospitalizationId" TEXT,
    "fullName" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "phone" TEXT,
    "idDocument" TEXT,
    "badgeNumber" TEXT NOT NULL,
    "overnight" BOOLEAN NOT NULL DEFAULT false,
    "startAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "PatientCompanion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PatientCompanion_clinicId_badgeNumber_key" ON "PatientCompanion"("clinicId", "badgeNumber");
CREATE INDEX "PatientCompanion_patientId_endAt_idx" ON "PatientCompanion"("patientId", "endAt");
ALTER TABLE "PatientCompanion" ADD CONSTRAINT "PatientCompanion_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientCompanion" ADD CONSTRAINT "PatientCompanion_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['QueueTicket', 'PatientCompanion'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
