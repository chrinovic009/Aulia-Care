-- Productivity journal: how long a workflow took, how many clicks and typed
-- fields. No clinical data and no patient: only to compare before / after.
CREATE TABLE "WorkflowMeasure" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "workflow" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "fieldsTyped" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowMeasure_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkflowMeasure_clinicId_workflow_startedAt_idx" ON "WorkflowMeasure"("clinicId", "workflow", "startedAt");
ALTER TABLE "WorkflowMeasure" ADD CONSTRAINT "WorkflowMeasure_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkflowMeasure" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkflowMeasure" FORCE ROW LEVEL SECURITY;
CREATE POLICY "WorkflowMeasure_tenant_isolation" ON "WorkflowMeasure"
  USING (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"))
  WITH CHECK (coalesce(current_setting('app.user_role', true), '') <> 'PATIENT' AND "aulia_clinic_reference_visible"("clinicId"));
GRANT SELECT, INSERT ON "WorkflowMeasure" TO aulia_app;
