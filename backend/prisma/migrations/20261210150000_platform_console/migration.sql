-- Platform console (DEV): groups, general managers' scopes, licences, platform
-- invoicing, installations, releases, security, support and the platform journal.
-- Technical metadata and aggregates only: no clinical content is stored here.

CREATE TABLE "HospitalGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "headquartersClinicId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HospitalGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HospitalGroup_code_key" ON "HospitalGroup"("code");

CREATE TABLE "HospitalGroupMember" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HospitalGroupMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HospitalGroupMember_clinicId_key" ON "HospitalGroupMember"("clinicId");
CREATE INDEX "HospitalGroupMember_groupId_idx" ON "HospitalGroupMember"("groupId");

CREATE TABLE "DirectorAssignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "functions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "grantedById" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    CONSTRAINT "DirectorAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DirectorAssignment_userId_idx" ON "DirectorAssignment"("userId");
CREATE INDEX "DirectorAssignment_clinicId_idx" ON "DirectorAssignment"("clinicId");
-- One active assignment per manager and establishment, and one main establishment per manager.
CREATE UNIQUE INDEX "DirectorAssignment_active_user_clinic" ON "DirectorAssignment"("userId", "clinicId") WHERE "revokedAt" IS NULL;
CREATE UNIQUE INDEX "DirectorAssignment_active_main" ON "DirectorAssignment"("userId") WHERE "revokedAt" IS NULL AND "isMain";

CREATE TABLE "PlatformPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PLAN',
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "periodMonths" INTEGER NOT NULL DEFAULT 12,
    "trialDays" INTEGER NOT NULL DEFAULT 0,
    "graceDays" INTEGER NOT NULL DEFAULT 15,
    "layers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformPlan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlatformPlan_code_key" ON "PlatformPlan"("code");

CREATE TABLE "PlatformLicence" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "trialEndsAt" TIMESTAMP(3),
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "addons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "suspendedAt" TIMESTAMP(3),
    "suspendedReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformLicence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformLicence_clinicId_idx" ON "PlatformLicence"("clinicId");
CREATE INDEX "PlatformLicence_status_endsAt_idx" ON "PlatformLicence"("status", "endsAt");

CREATE TABLE "PlatformInvoice" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "licenceId" TEXT,
    "number" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformInvoice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlatformInvoice_number_key" ON "PlatformInvoice"("number");
CREATE INDEX "PlatformInvoice_clinicId_idx" ON "PlatformInvoice"("clinicId");
CREATE INDEX "PlatformInvoice_status_dueAt_idx" ON "PlatformInvoice"("status", "dueAt");

CREATE TABLE "PlatformPayment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PAYMENT',
    "amount" DECIMAL(12,2) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformPayment_clinicId_idx" ON "PlatformPayment"("clinicId");
CREATE INDEX "PlatformPayment_invoiceId_idx" ON "PlatformPayment"("invoiceId");

CREATE TABLE "PlatformInstallation" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CLINIC_CORE',
    "hostname" TEXT,
    "keyHash" TEXT NOT NULL,
    "version" TEXT,
    "lastHeartbeatAt" TIMESTAMP(3),
    "lastBackupAt" TIMESTAMP(3),
    "lastBackupOk" BOOLEAN,
    "lastSyncAt" TIMESTAMP(3),
    "syncBacklog" INTEGER,
    "cpuPercent" DOUBLE PRECISION,
    "memoryPercent" DOUBLE PRECISION,
    "diskPercent" DOUBLE PRECISION,
    "errorCount24h" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "services" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformInstallation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlatformInstallation_keyHash_key" ON "PlatformInstallation"("keyHash");
CREATE INDEX "PlatformInstallation_clinicId_idx" ON "PlatformInstallation"("clinicId");

CREATE TABLE "PlatformRelease" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'STABLE',
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "rolloutPercent" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformRelease_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlatformRelease_version_key" ON "PlatformRelease"("version");

CREATE TABLE "PlatformDeployment" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "previousVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformDeployment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformDeployment_clinicId_idx" ON "PlatformDeployment"("clinicId");
CREATE INDEX "PlatformDeployment_releaseId_idx" ON "PlatformDeployment"("releaseId");

CREATE TABLE "PlatformSecurityEvent" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "metadata" JSONB,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    CONSTRAINT "PlatformSecurityEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformSecurityEvent_clinicId_idx" ON "PlatformSecurityEvent"("clinicId");
CREATE INDEX "PlatformSecurityEvent_status_severity_idx" ON "PlatformSecurityEvent"("status", "severity");

CREATE TABLE "PlatformPolicy" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformPolicy_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "MedicalAccessRequest" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicalAccessRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MedicalAccessRequest_clinicId_status_idx" ON "MedicalAccessRequest"("clinicId", "status");

CREATE TABLE "PlatformSupportTicket" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'TECHNICAL',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToName" TEXT,
    "openedById" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "firstResponseAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformSupportTicket_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformSupportTicket_clinicId_idx" ON "PlatformSupportTicket"("clinicId");
CREATE INDEX "PlatformSupportTicket_status_priority_idx" ON "PlatformSupportTicket"("status", "priority");

CREATE TABLE "PlatformAuditEvent" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "clinicId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformAuditEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformAuditEvent_clinicId_idx" ON "PlatformAuditEvent"("clinicId");
CREATE INDEX "PlatformAuditEvent_action_createdAt_idx" ON "PlatformAuditEvent"("action", "createdAt");

ALTER TABLE "HospitalGroupMember" ADD CONSTRAINT "HospitalGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "HospitalGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HospitalGroupMember" ADD CONSTRAINT "HospitalGroupMember_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DirectorAssignment" ADD CONSTRAINT "DirectorAssignment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformLicence" ADD CONSTRAINT "PlatformLicence_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformLicence" ADD CONSTRAINT "PlatformLicence_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlatformPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_licenceId_fkey" FOREIGN KEY ("licenceId") REFERENCES "PlatformLicence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PlatformPayment" ADD CONSTRAINT "PlatformPayment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformPayment" ADD CONSTRAINT "PlatformPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PlatformInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformInstallation" ADD CONSTRAINT "PlatformInstallation_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformDeployment" ADD CONSTRAINT "PlatformDeployment_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformDeployment" ADD CONSTRAINT "PlatformDeployment_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "PlatformRelease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformSecurityEvent" ADD CONSTRAINT "PlatformSecurityEvent_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicalAccessRequest" ADD CONSTRAINT "MedicalAccessRequest_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformSupportTicket" ADD CONSTRAINT "PlatformSupportTicket_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every table carrying a clinicId is isolated per establishment; the platform DEV sees all rows.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['HospitalGroupMember','DirectorAssignment','PlatformLicence','PlatformInvoice','PlatformPayment','PlatformInstallation','PlatformDeployment','PlatformSecurityEvent','MedicalAccessRequest','PlatformSupportTicket','PlatformAuditEvent']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId")) WITH CHECK (coalesce(current_setting(''app.user_role'', true), '''') <> ''PATIENT'' AND "aulia_clinic_reference_visible"("clinicId"))', t || '_tenant_isolation', t);
  END LOOP;
END $$;

-- Platform-only catalogues: no establishment column, readable by the application role.
GRANT SELECT, INSERT, UPDATE ON "HospitalGroup", "HospitalGroupMember", "DirectorAssignment", "PlatformPlan", "PlatformLicence", "PlatformInvoice", "PlatformInstallation", "PlatformRelease", "PlatformDeployment", "PlatformSecurityEvent", "PlatformPolicy", "MedicalAccessRequest", "PlatformSupportTicket" TO aulia_app;
GRANT DELETE ON "HospitalGroupMember" TO aulia_app;
-- Payments and the platform journal are append-only.
GRANT SELECT, INSERT ON "PlatformPayment", "PlatformAuditEvent" TO aulia_app;
