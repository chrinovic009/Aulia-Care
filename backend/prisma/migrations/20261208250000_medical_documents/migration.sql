-- Signed medical documents (certificates, sick leave, referral letters, discharge reports, birth declarations, consents).
CREATE TABLE "MedicalDocument" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SIGNED',
    "content" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "hospitalizationId" TEXT,
    "authorId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    CONSTRAINT "MedicalDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MedicalDocument_clinicId_number_key" ON "MedicalDocument"("clinicId", "number");
CREATE INDEX "MedicalDocument_patientId_signedAt_idx" ON "MedicalDocument"("patientId", "signedAt");
CREATE INDEX "MedicalDocument_clinicId_kind_signedAt_idx" ON "MedicalDocument"("clinicId", "kind", "signedAt");
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MedicalDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY "MedicalDocument_tenant_isolation" ON "MedicalDocument" USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "MedicalDocument" TO aulia_app;
-- A signed document is never rewritten: only its cancellation fields may change.
CREATE OR REPLACE FUNCTION "aulia_medical_document_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."content" IS DISTINCT FROM OLD."content" OR NEW."contentHash" IS DISTINCT FROM OLD."contentHash" OR NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."patientId" IS DISTINCT FROM OLD."patientId" OR NEW."authorId" IS DISTINCT FROM OLD."authorId" OR NEW."signedAt" IS DISTINCT FROM OLD."signedAt" OR NEW."kind" IS DISTINCT FROM OLD."kind" THEN
    RAISE EXCEPTION 'Un document médical signé ne peut pas être modifié ; annulez-le et émettez-en un nouveau.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "MedicalDocument_immutable" BEFORE UPDATE ON "MedicalDocument" FOR EACH ROW EXECUTE FUNCTION "aulia_medical_document_immutable"();
