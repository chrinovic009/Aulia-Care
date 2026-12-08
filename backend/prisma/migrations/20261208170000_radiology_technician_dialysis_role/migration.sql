-- Regulation is now a space of the ambulance unit; the role becomes the dialysis staff.
ALTER TYPE "RoleSlug" RENAME VALUE 'DISPATCHER' TO 'DIALYSIS_STAFF';
ALTER TYPE "RoleSlug" ADD VALUE IF NOT EXISTS 'RADIOLOGY_TECHNICIAN' AFTER 'RADIOLOGIST';
