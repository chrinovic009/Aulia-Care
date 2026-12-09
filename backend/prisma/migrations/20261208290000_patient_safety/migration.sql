-- Adverse event reporting with corrective actions, patient complaints and satisfaction surveys.
CREATE TABLE "AdverseEvent" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "number" TEXT NOT NULL, "type" TEXT NOT NULL, "severity" INTEGER NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL, "location" TEXT, "patientId" TEXT, "description" TEXT NOT NULL, "immediateActions" TEXT,
    "anonymous" BOOLEAN NOT NULL DEFAULT false, "reportedById" TEXT, "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'DECLARE', "directionNoticeBy" TIMESTAMP(3), "analysisBy" TIMESTAMP(3) NOT NULL,
    "rootCauses" TEXT, "analysisMethod" TEXT, "analyzedById" TEXT, "analyzedAt" TIMESTAMP(3), "closedById" TEXT, "closedAt" TIMESTAMP(3), "closingNote" TEXT,
    CONSTRAINT "AdverseEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdverseEvent_clinicId_number_key" ON "AdverseEvent"("clinicId", "number");
CREATE INDEX "AdverseEvent_clinicId_status_idx" ON "AdverseEvent"("clinicId", "status");
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AdverseEvent" ADD CONSTRAINT "AdverseEvent_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CorrectiveAction" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "eventId" TEXT NOT NULL, "description" TEXT NOT NULL, "owner" TEXT NOT NULL, "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'A_FAIRE', "doneAt" TIMESTAMP(3), "doneById" TEXT, "evidence" TEXT, "createdById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CorrectiveAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CorrectiveAction_eventId_idx" ON "CorrectiveAction"("eventId");
ALTER TABLE "CorrectiveAction" ADD CONSTRAINT "CorrectiveAction_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CorrectiveAction" ADD CONSTRAINT "CorrectiveAction_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AdverseEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PatientComplaint" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "number" TEXT NOT NULL, "patientId" TEXT, "complainantName" TEXT NOT NULL, "complainantPhone" TEXT,
    "relation" TEXT, "channel" TEXT NOT NULL, "category" TEXT NOT NULL, "service" TEXT, "description" TEXT NOT NULL,
    "receivedById" TEXT NOT NULL, "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "acknowledgeBy" TIMESTAMP(3) NOT NULL, "answerBy" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECUE', "acknowledgedAt" TIMESTAMP(3), "response" TEXT, "respondedById" TEXT, "respondedAt" TIMESTAMP(3), "outcome" TEXT, "linkedEventId" TEXT,
    CONSTRAINT "PatientComplaint_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PatientComplaint_clinicId_number_key" ON "PatientComplaint"("clinicId", "number");
CREATE INDEX "PatientComplaint_clinicId_status_idx" ON "PatientComplaint"("clinicId", "status");
ALTER TABLE "PatientComplaint" ADD CONSTRAINT "PatientComplaint_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientComplaint" ADD CONSTRAINT "PatientComplaint_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SatisfactionSurvey" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "patientId" TEXT, "service" TEXT, "context" TEXT NOT NULL, "answers" JSONB NOT NULL, "recommendation" INTEGER NOT NULL,
    "comment" TEXT, "collectedById" TEXT NOT NULL, "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SatisfactionSurvey_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SatisfactionSurvey_clinicId_collectedAt_idx" ON "SatisfactionSurvey"("clinicId", "collectedAt");
ALTER TABLE "SatisfactionSurvey" ADD CONSTRAINT "SatisfactionSurvey_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SatisfactionSurvey" ADD CONSTRAINT "SatisfactionSurvey_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['AdverseEvent', 'CorrectiveAction', 'PatientComplaint', 'SatisfactionSurvey'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
