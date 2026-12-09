-- Two-factor authentication (TOTP) for staff accounts; SMS/WhatsApp reminders with an outbox.
ALTER TABLE "User" ADD COLUMN "totpSecretCipher" TEXT, ADD COLUMN "totpPendingCipher" TEXT, ADD COLUMN "totpEnabledAt" TIMESTAMP(3), ADD COLUMN "totpLastStep" INTEGER;
ALTER TABLE "Patient" ADD COLUMN "messagingOptOut" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "MessagingSetting" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "enabled" BOOLEAN NOT NULL DEFAULT false, "channel" TEXT NOT NULL DEFAULT 'SMS',
    "reminderHoursBefore" INTEGER NOT NULL DEFAULT 24, "senderName" TEXT, "reminderTemplate" TEXT, "updatedById" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessagingSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MessagingSetting_clinicId_key" ON "MessagingSetting"("clinicId");
ALTER TABLE "MessagingSetting" ADD CONSTRAINT "MessagingSetting_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OutboundMessage" (
    "id" TEXT NOT NULL, "clinicId" TEXT NOT NULL, "patientId" TEXT, "channel" TEXT NOT NULL, "to" TEXT NOT NULL, "body" TEXT NOT NULL, "purpose" TEXT NOT NULL,
    "dedupeKey" TEXT, "status" TEXT NOT NULL DEFAULT 'QUEUED', "attempts" INTEGER NOT NULL DEFAULT 0, "lastError" TEXT, "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "sendAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "sentAt" TIMESTAMP(3), "createdById" TEXT,
    CONSTRAINT "OutboundMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OutboundMessage_clinicId_dedupeKey_key" ON "OutboundMessage"("clinicId", "dedupeKey");
CREATE INDEX "OutboundMessage_status_sendAfter_idx" ON "OutboundMessage"("status", "sendAfter");
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['MessagingSetting', 'OutboundMessage'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
