-- Specialist requests: opinion or orientation, addressed to a named clinician
-- or to a specialty (first available specialist), sent from a consultation, a
-- hospital stay or a care-unit episode, by physicians, surgeons,
-- anaesthesiologists and midwives. Urgent requests not taken in time are
-- escalated to the on-call clinicians; an orientation carries its fee.
ALTER TABLE "ConsultationReferral"
  ALTER COLUMN "sourceConsultationId" DROP NOT NULL,
  ALTER COLUMN "recipientId" DROP NOT NULL,
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'AVIS',
  ADD COLUMN "sourceKind" TEXT NOT NULL DEFAULT 'CONSULTATION',
  ADD COLUMN "hospitalizationId" TEXT,
  ADD COLUMN "careEpisodeId" TEXT,
  ADD COLUMN "senderRole" TEXT,
  ADD COLUMN "targetSpecialty" TEXT,
  ADD COLUMN "acceptedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedAt" TIMESTAMP(3),
  ADD COLUMN "responseSignedAt" TIMESTAMP(3),
  ADD COLUMN "responseHash" TEXT,
  ADD COLUMN "invoiceId" TEXT,
  ADD COLUMN "billingNote" TEXT;

ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_hospitalizationId_fkey" FOREIGN KEY ("hospitalizationId") REFERENCES "Hospitalization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_careEpisodeId_fkey" FOREIGN KEY ("careEpisodeId") REFERENCES "CareEpisode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one source encounter; a recipient or a target specialty; known values.
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_one_source" CHECK (num_nonnulls("sourceConsultationId", "hospitalizationId", "careEpisodeId") = 1);
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_addressed" CHECK ("recipientId" IS NOT NULL OR "targetSpecialty" IS NOT NULL);
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_kind" CHECK ("kind" IN ('AVIS', 'ORIENTATION'));
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_source_kind" CHECK ("sourceKind" IN ('CONSULTATION', 'SEJOUR', 'EPISODE'));
-- An accepted request always has the clinician who took it.
ALTER TABLE "ConsultationReferral" ADD CONSTRAINT "ConsultationReferral_taken_by_someone" CHECK ("status" = 'REQUESTED' OR "status" = 'CANCELLED' OR "recipientId" IS NOT NULL);

CREATE INDEX "ConsultationReferral_clinicId_targetSpecialty_status_idx" ON "ConsultationReferral"("clinicId", "targetSpecialty", "status");
CREATE INDEX "ConsultationReferral_clinicId_urgency_status_idx" ON "ConsultationReferral"("clinicId", "urgency", "status");
