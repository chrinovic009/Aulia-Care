-- 1. The precise address belongs to the rooms. A room without one takes the
--    address its service unit was given when units still carried it.
UPDATE "Room" r
SET "building" = u."building",
    "floor" = u."floor",
    "wing" = COALESCE(r."wing", u."wing"),
    "location" = COALESCE(r."location", u."location")
FROM "ServiceUnit" u
WHERE r."serviceUnitId" = u."id"
  AND (r."building" IS NULL OR btrim(r."building") = '' OR r."floor" IS NULL OR btrim(r."floor") = '')
  AND u."building" IS NOT NULL AND btrim(u."building") <> ''
  AND u."floor" IS NOT NULL AND btrim(u."floor") <> '';

-- 2. CPN billing chosen by the establishment.
CREATE TYPE "AntenatalBillingMode" AS ENUM ('FREE', 'PER_VISIT', 'PER_PREGNANCY');

CREATE TABLE "AntenatalPricing" (
    "clinicId" TEXT NOT NULL,
    "mode" "AntenatalBillingMode" NOT NULL DEFAULT 'FREE',
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AntenatalPricing_pkey" PRIMARY KEY ("clinicId")
);

ALTER TABLE "AntenatalCare" ADD COLUMN "invoiceId" TEXT;
ALTER TABLE "AntenatalVisit" ADD COLUMN "invoiceId" TEXT;

-- 3. Unit responsables and the tree of care offerings with their prices.
CREATE TABLE "ServiceUnitResponsable" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceUnitResponsable_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CareOffering" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "serviceUnitId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "price" DECIMAL(12,2),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareOffering_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CareOfferingPrice" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "amount" DECIMAL(12,2),
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "setById" TEXT,

    CONSTRAINT "CareOfferingPrice_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "InvoiceLine" ADD COLUMN "careOfferingId" TEXT;

CREATE UNIQUE INDEX "ServiceUnitResponsable_serviceUnitId_userId_key" ON "ServiceUnitResponsable"("serviceUnitId", "userId");
CREATE INDEX "ServiceUnitResponsable_clinicId_userId_idx" ON "ServiceUnitResponsable"("clinicId", "userId");
CREATE INDEX "CareOffering_clinicId_serviceUnitId_idx" ON "CareOffering"("clinicId", "serviceUnitId");
CREATE INDEX "CareOffering_parentId_idx" ON "CareOffering"("parentId");
CREATE INDEX "CareOfferingPrice_offeringId_startsAt_idx" ON "CareOfferingPrice"("offeringId", "startsAt");
CREATE INDEX "InvoiceLine_careOfferingId_idx" ON "InvoiceLine"("careOfferingId");
-- Two active items with the same name under the same parent would be billed ambiguously.
CREATE UNIQUE INDEX "CareOffering_active_sibling_name_key" ON "CareOffering"("serviceUnitId", COALESCE("parentId", ''), lower("name")) WHERE "active";

ALTER TABLE "AntenatalPricing" ADD CONSTRAINT "AntenatalPricing_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceUnitResponsable" ADD CONSTRAINT "ServiceUnitResponsable_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceUnitResponsable" ADD CONSTRAINT "ServiceUnitResponsable_serviceUnitId_fkey" FOREIGN KEY ("serviceUnitId") REFERENCES "ServiceUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceUnitResponsable" ADD CONSTRAINT "ServiceUnitResponsable_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CareOffering" ADD CONSTRAINT "CareOffering_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareOffering" ADD CONSTRAINT "CareOffering_serviceUnitId_fkey" FOREIGN KEY ("serviceUnitId") REFERENCES "ServiceUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareOffering" ADD CONSTRAINT "CareOffering_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CareOffering"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareOfferingPrice" ADD CONSTRAINT "CareOfferingPrice_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CareOfferingPrice" ADD CONSTRAINT "CareOfferingPrice_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CareOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Establishment isolation: staff of the establishment only, never a patient-portal session.
ALTER TABLE "AntenatalPricing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AntenatalPricing" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AntenatalPricing_tenant_isolation" ON "AntenatalPricing"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "AntenatalPricing" TO aulia_app;

ALTER TABLE "ServiceUnitResponsable" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServiceUnitResponsable" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ServiceUnitResponsable_tenant_isolation" ON "ServiceUnitResponsable"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "ServiceUnitResponsable" TO aulia_app;

ALTER TABLE "CareOffering" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CareOffering" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CareOffering_tenant_isolation" ON "CareOffering"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT, UPDATE ON "CareOffering" TO aulia_app;

-- A price is never rewritten: a new one starts, the previous one ends.
ALTER TABLE "CareOfferingPrice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CareOfferingPrice" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CareOfferingPrice_tenant_isolation" ON "CareOfferingPrice"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT ON "CareOfferingPrice" TO aulia_app;
GRANT UPDATE ("endsAt") ON "CareOfferingPrice" TO aulia_app;
