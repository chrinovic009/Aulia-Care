-- Cash desk: daily USD/CDF rate, cash sessions (opening, counted closing,
-- variance, hand-over to finance), payments in USD, hospitalization deposits.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'DEPOSIT';

CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "usdToCdf" DECIMAL(14,4) NOT NULL,
    "setById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExchangeRate_clinicId_day_key" ON "ExchangeRate"("clinicId", "day");
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CashSession" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingCdf" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingUsd" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),
    "expectedCdf" DECIMAL(14,2),
    "expectedUsd" DECIMAL(14,2),
    "countedCdf" DECIMAL(14,2),
    "countedUsd" DECIMAL(14,2),
    "varianceCdf" DECIMAL(14,2),
    "varianceUsd" DECIMAL(14,2),
    "closingNote" TEXT,
    "handedToId" TEXT,
    "handedAt" TIMESTAMP(3),
    CONSTRAINT "CashSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CashSession_clinicId_status_idx" ON "CashSession"("clinicId", "status");
CREATE INDEX "CashSession_cashierId_status_idx" ON "CashSession"("cashierId", "status");
ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- One open session per cashier.
CREATE UNIQUE INDEX "CashSession_one_open_per_cashier" ON "CashSession"("cashierId") WHERE "status" = 'OPEN';

ALTER TABLE "Payment" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'CDF',
  ADD COLUMN "paidAmount" DECIMAL(14,2),
  ADD COLUMN "exchangeRate" DECIMAL(14,4),
  ADD COLUMN "cashSessionId" TEXT;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Payment_cashSessionId_idx" ON "Payment"("cashSessionId");

CREATE TABLE "PatientDeposit" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "hospitalizationId" TEXT,
    "amountCdf" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'CDF',
    "paidAmount" DECIMAL(14,2) NOT NULL,
    "exchangeRate" DECIMAL(14,4),
    "method" "PaymentMethod" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'HELD',
    "usedCdf" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "receivedById" TEXT NOT NULL,
    "cashSessionId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refundedCdf" DECIMAL(14,2),
    "refundedAt" TIMESTAMP(3),
    "refundedById" TEXT,
    "refundSessionId" TEXT,
    "note" TEXT,
    CONSTRAINT "PatientDeposit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PatientDeposit_clinicId_status_idx" ON "PatientDeposit"("clinicId", "status");
CREATE INDEX "PatientDeposit_patientId_idx" ON "PatientDeposit"("patientId");
ALTER TABLE "PatientDeposit" ADD CONSTRAINT "PatientDeposit_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientDeposit" ADD CONSTRAINT "PatientDeposit_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ExchangeRate', 'CashSession', 'PatientDeposit'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO aulia_app', t);
  END LOOP;
END $$;
