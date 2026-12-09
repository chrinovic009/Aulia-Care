-- Rooms have an explicit use, and every place where a patient is sent has a
-- precise address (building, floor, wing) inside the establishment.

-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('HOSPITALIZATION', 'CONSULTATION', 'NURSING_STATION', 'PARAMEDICAL', 'WAITING_ROOM', 'RECEPTION', 'CASHIER', 'ADMINISTRATIVE_OFFICE');

-- AlterTable
ALTER TABLE "Room" ADD COLUMN "kind" "RoomKind" NOT NULL DEFAULT 'HOSPITALIZATION',
ADD COLUMN "building" TEXT,
ADD COLUMN "floor" TEXT,
ADD COLUMN "wing" TEXT,
ADD COLUMN "paramedicalServiceId" TEXT;

ALTER TABLE "Service" ADD COLUMN "building" TEXT,
ADD COLUMN "floor" TEXT,
ADD COLUMN "wing" TEXT,
ADD COLUMN "location" TEXT;

ALTER TABLE "ServiceUnit" ADD COLUMN "building" TEXT,
ADD COLUMN "floor" TEXT,
ADD COLUMN "wing" TEXT;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_paramedicalServiceId_fkey" FOREIGN KEY ("paramedicalServiceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing rooms were classified by their name only: keep that reading as the
-- starting kind (the administration can correct it).
UPDATE "Room" r SET "kind" = CASE
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ '(cabinet|consultation)' THEN 'CONSULTATION'::"RoomKind"
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ 'caisse' THEN 'CASHIER'::"RoomKind"
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ '(r[eé]ception|accueil)' THEN 'RECEPTION'::"RoomKind"
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ '(attente)' THEN 'WAITING_ROOM'::"RoomKind"
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ '(infirmerie)' THEN 'NURSING_STATION'::"RoomKind"
  WHEN lower(coalesce(r."name", '') || ' ' || r."number" || ' ' || coalesce(u."name", '')) ~ '(administrat|secr[eé]tariat|bureau|direction)' THEN 'ADMINISTRATIVE_OFFICE'::"RoomKind"
  ELSE 'HOSPITALIZATION'::"RoomKind"
END
FROM "ServiceUnit" u
WHERE u."id" = r."serviceUnitId";

CREATE INDEX "Room_kind_idx" ON "Room"("kind");
