ALTER TABLE "maintenance_reports" DROP CONSTRAINT "maintenance_reports_reportingEmployeeId_fkey";

-- AlterTable
ALTER TABLE "maintenance_reports" ADD COLUMN     "createdByUserId" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ALTER COLUMN "reportingEmployeeId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "maintenance_photos" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "uploadedByUserId" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'REPORT',
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_photos_reportId_idx" ON "maintenance_photos"("reportId");

-- CreateIndex
CREATE INDEX "maintenance_reports_assignedTechnicianId_idx" ON "maintenance_reports"("assignedTechnicianId");

-- CreateIndex
CREATE INDEX "maintenance_reports_reportingEmployeeId_idx" ON "maintenance_reports"("reportingEmployeeId");

-- AddForeignKey
ALTER TABLE "maintenance_reports" ADD CONSTRAINT "maintenance_reports_reportingEmployeeId_fkey" FOREIGN KEY ("reportingEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_photos" ADD CONSTRAINT "maintenance_photos_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "maintenance_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

