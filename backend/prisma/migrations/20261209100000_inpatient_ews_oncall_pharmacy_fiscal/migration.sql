-- Inpatient physician follow-up (progress notes, discharge modes), NEWS2 early
-- warning scores, medical on-call roster, ward pharmacy stock / returns /
-- pharmacovigilance, and DGI tax invoice normalisation.
ALTER TABLE "Hospitalization" ADD COLUMN     "dischargeMode" TEXT,
ADD COLUMN     "dischargedById" TEXT,
ADD COLUMN     "spo2Scale2" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "spo2Scale2At" TIMESTAMP(3),
ADD COLUMN     "spo2Scale2ById" TEXT;

CREATE TABLE "InpatientProgressNote" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "hospitalizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'VISITE',
    "evolution" TEXT,
    "examination" TEXT,
    "assessment" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "correctsId" TEXT,
    "writtenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contentHash" TEXT NOT NULL,

    CONSTRAINT "InpatientProgressNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EarlyWarningScore" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "hospitalizationId" TEXT,
    "nursingActId" TEXT,
    "system" TEXT NOT NULL DEFAULT 'NEWS2',
    "score" INTEGER,
    "complete" BOOLEAN NOT NULL,
    "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "components" JSONB NOT NULL,
    "risk" TEXT NOT NULL,
    "redFlag" BOOLEAN NOT NULL DEFAULT false,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "nextObservationDue" TIMESTAMP(3),
    "escalation" TEXT NOT NULL DEFAULT 'AUCUNE',
    "notifiedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notifiedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "response" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EarlyWarningScore_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OnCallLine" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "roles" TEXT[],
    "serviceUnitId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnCallLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OnCallShift" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "contactPhone" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "OnCallShift_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardStockLevel" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "dotation" INTEGER NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WardStockLevel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardStock" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WardStock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardRequisition" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DEMANDEE',
    "note" TEXT,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "servedById" TEXT,
    "servedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3),
    "receptionNote" TEXT,

    CONSTRAINT "WardRequisition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardRequisitionLine" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "requested" INTEGER NOT NULL,
    "served" INTEGER NOT NULL DEFAULT 0,
    "refusalReason" TEXT,

    CONSTRAINT "WardRequisitionLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardStockMovement" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "patientId" TEXT,
    "requisitionId" TEXT,
    "returnId" TEXT,
    "actorId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WardStockMovement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MedicationReturn" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "dispenseId" TEXT,
    "prescriptionId" TEXT,
    "serviceUnitId" TEXT,
    "patientId" TEXT,
    "broughtBy" TEXT,
    "receivedById" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "creditAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "refundRequestId" TEXT,

    CONSTRAINT "MedicationReturn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MedicationReturnLine" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "lotId" TEXT,
    "quantity" INTEGER NOT NULL,
    "condition" TEXT NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "MedicationReturnLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PharmacovigilanceReport" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "suspectedDrug" TEXT NOT NULL,
    "medicationId" TEXT,
    "lotNumber" TEXT,
    "indication" TEXT,
    "drugStartedAt" TIMESTAMP(3),
    "reaction" TEXT NOT NULL,
    "onsetAt" TIMESTAMP(3) NOT NULL,
    "seriousness" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "outcome" TEXT NOT NULL,
    "actionTaken" TEXT NOT NULL,
    "dechallenge" TEXT,
    "rechallenge" TEXT,
    "otherDrugs" TEXT,
    "reporterId" TEXT NOT NULL,
    "reporterRole" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'DECLAREE',
    "transmitBy" TIMESTAMP(3),
    "causality" TEXT,
    "assessedById" TEXT,
    "assessedAt" TIMESTAMP(3),
    "assessmentNote" TEXT,
    "allergyId" TEXT,
    "transmittedAt" TIMESTAMP(3),
    "transmittedById" TEXT,
    "transmissionReference" TEXT,

    CONSTRAINT "PharmacovigilanceReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FiscalSetting" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "nif" TEXT,
    "defNim" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'MANUEL',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalSetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FiscalNormalization" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "buyerType" TEXT NOT NULL,
    "buyerName" TEXT,
    "buyerNif" TEXT,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "defCode" TEXT NOT NULL,
    "defCounters" TEXT NOT NULL,
    "defNim" TEXT NOT NULL,
    "defDateTime" TIMESTAMP(3) NOT NULL,
    "qrPayload" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contentHash" TEXT NOT NULL,

    CONSTRAINT "FiscalNormalization_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InpatientProgressNote_clinicId_hospitalizationId_writtenAt_idx" ON "InpatientProgressNote"("clinicId", "hospitalizationId", "writtenAt");

CREATE UNIQUE INDEX "EarlyWarningScore_nursingActId_key" ON "EarlyWarningScore"("nursingActId");

CREATE INDEX "EarlyWarningScore_clinicId_patientId_observedAt_idx" ON "EarlyWarningScore"("clinicId", "patientId", "observedAt");

CREATE INDEX "EarlyWarningScore_clinicId_escalation_idx" ON "EarlyWarningScore"("clinicId", "escalation");

CREATE UNIQUE INDEX "OnCallLine_clinicId_name_key" ON "OnCallLine"("clinicId", "name");

CREATE INDEX "OnCallShift_clinicId_startsAt_idx" ON "OnCallShift"("clinicId", "startsAt");

CREATE INDEX "OnCallShift_userId_startsAt_idx" ON "OnCallShift"("userId", "startsAt");

CREATE UNIQUE INDEX "WardStockLevel_serviceUnitId_medicationId_key" ON "WardStockLevel"("serviceUnitId", "medicationId");

CREATE INDEX "WardStock_clinicId_serviceUnitId_idx" ON "WardStock"("clinicId", "serviceUnitId");

CREATE UNIQUE INDEX "WardStock_serviceUnitId_lotId_key" ON "WardStock"("serviceUnitId", "lotId");

CREATE INDEX "WardRequisition_clinicId_status_idx" ON "WardRequisition"("clinicId", "status");

CREATE UNIQUE INDEX "WardRequisition_clinicId_number_key" ON "WardRequisition"("clinicId", "number");

CREATE INDEX "WardRequisitionLine_requisitionId_idx" ON "WardRequisitionLine"("requisitionId");

CREATE INDEX "WardStockMovement_clinicId_serviceUnitId_createdAt_idx" ON "WardStockMovement"("clinicId", "serviceUnitId", "createdAt");

CREATE INDEX "MedicationReturn_clinicId_receivedAt_idx" ON "MedicationReturn"("clinicId", "receivedAt");

CREATE UNIQUE INDEX "MedicationReturn_clinicId_number_key" ON "MedicationReturn"("clinicId", "number");

CREATE INDEX "MedicationReturnLine_returnId_idx" ON "MedicationReturnLine"("returnId");

CREATE INDEX "PharmacovigilanceReport_clinicId_status_idx" ON "PharmacovigilanceReport"("clinicId", "status");

CREATE UNIQUE INDEX "PharmacovigilanceReport_clinicId_number_key" ON "PharmacovigilanceReport"("clinicId", "number");

CREATE UNIQUE INDEX "FiscalSetting_clinicId_key" ON "FiscalSetting"("clinicId");

CREATE UNIQUE INDEX "FiscalNormalization_invoiceId_key" ON "FiscalNormalization"("invoiceId");

CREATE INDEX "FiscalNormalization_clinicId_recordedAt_idx" ON "FiscalNormalization"("clinicId", "recordedAt");

ALTER TABLE "InpatientProgressNote" ADD CONSTRAINT "InpatientProgressNote_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InpatientProgressNote" ADD CONSTRAINT "InpatientProgressNote_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InpatientProgressNote" ADD CONSTRAINT "InpatientProgressNote_hospitalizationId_fkey" FOREIGN KEY ("hospitalizationId") REFERENCES "Hospitalization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EarlyWarningScore" ADD CONSTRAINT "EarlyWarningScore_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EarlyWarningScore" ADD CONSTRAINT "EarlyWarningScore_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EarlyWarningScore" ADD CONSTRAINT "EarlyWarningScore_hospitalizationId_fkey" FOREIGN KEY ("hospitalizationId") REFERENCES "Hospitalization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OnCallLine" ADD CONSTRAINT "OnCallLine_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OnCallShift" ADD CONSTRAINT "OnCallShift_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OnCallShift" ADD CONSTRAINT "OnCallShift_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "OnCallLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardStockLevel" ADD CONSTRAINT "WardStockLevel_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardStock" ADD CONSTRAINT "WardStock_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardRequisition" ADD CONSTRAINT "WardRequisition_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardRequisitionLine" ADD CONSTRAINT "WardRequisitionLine_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardRequisitionLine" ADD CONSTRAINT "WardRequisitionLine_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "WardRequisition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WardStockMovement" ADD CONSTRAINT "WardStockMovement_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MedicationReturn" ADD CONSTRAINT "MedicationReturn_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MedicationReturnLine" ADD CONSTRAINT "MedicationReturnLine_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MedicationReturnLine" ADD CONSTRAINT "MedicationReturnLine_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "MedicationReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PharmacovigilanceReport" ADD CONSTRAINT "PharmacovigilanceReport_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PharmacovigilanceReport" ADD CONSTRAINT "PharmacovigilanceReport_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FiscalSetting" ADD CONSTRAINT "FiscalSetting_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FiscalNormalization" ADD CONSTRAINT "FiscalNormalization_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FiscalNormalization" ADD CONSTRAINT "FiscalNormalization_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['InpatientProgressNote', 'EarlyWarningScore', 'OnCallLine', 'OnCallShift', 'WardStockLevel', 'WardStock', 'WardRequisition', 'WardRequisitionLine', 'WardStockMovement', 'MedicationReturn', 'MedicationReturnLine', 'PharmacovigilanceReport', 'FiscalSetting', 'FiscalNormalization'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
  END LOOP;
END $$;

-- Signed clinical and fiscal records are append-only for the application role.
REVOKE UPDATE, DELETE ON "InpatientProgressNote", "FiscalNormalization", "MedicationReturnLine", "WardStockMovement" FROM aulia_app;
GRANT SELECT, INSERT ON "InpatientProgressNote", "FiscalNormalization", "MedicationReturnLine", "WardStockMovement" TO aulia_app;
GRANT SELECT, INSERT, UPDATE ON "EarlyWarningScore", "OnCallLine", "OnCallShift", "WardStockLevel", "WardStock", "WardRequisition", "WardRequisitionLine", "MedicationReturn", "PharmacovigilanceReport", "FiscalSetting" TO aulia_app;

-- Physician notes and fiscal normalisations are never rewritten (a correction is an addendum / a credit note).
CREATE OR REPLACE FUNCTION "aulia_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% est en ajout seul : % refusé.', TG_TABLE_NAME, TG_OP USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "InpatientProgressNote_append_only" BEFORE UPDATE OR DELETE ON "InpatientProgressNote" FOR EACH ROW EXECUTE FUNCTION "aulia_append_only"();
CREATE TRIGGER "FiscalNormalization_append_only" BEFORE UPDATE OR DELETE ON "FiscalNormalization" FOR EACH ROW EXECUTE FUNCTION "aulia_append_only"();

-- A DGI-normalised invoice keeps its amount and cannot be cancelled or deleted:
-- the correction is a credit note, whatever code path attempts the change.
CREATE OR REPLACE FUNCTION "aulia_guard_normalized_invoice"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FiscalNormalization" f WHERE f."invoiceId" = OLD."id") AND (
       NEW."totalAmount" IS DISTINCT FROM OLD."totalAmount"
       OR (NEW."status" = 'CANCELLED' AND OLD."status" <> 'CANCELLED')
       OR (NEW."deletedAt" IS NOT NULL AND OLD."deletedAt" IS NULL)) THEN
    RAISE EXCEPTION 'Facture normalisée DGI : montant et statut figés ; émettez une facture d''avoir.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Invoice_normalized_guard" BEFORE UPDATE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION "aulia_guard_normalized_invoice"();
