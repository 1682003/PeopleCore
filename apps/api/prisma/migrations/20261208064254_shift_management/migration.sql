-- CreateEnum
CREATE TYPE "ShiftAssignmentStatus" AS ENUM ('ACTIVE', 'ENDED', 'CANCELLED');

-- CreateTable
CREATE TABLE "shift_templates" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "gracePeriodMinutes" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "shiftTemplateId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "status" "ShiftAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assignedByUserId" UUID,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shift_templates_organizationId_isActive_idx" ON "shift_templates"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "shift_templates_id_organizationId_key" ON "shift_templates"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "shift_templates_organizationId_code_key" ON "shift_templates"("organizationId", "code");

-- CreateIndex
CREATE INDEX "shift_assignments_organizationId_employeeId_status_idx" ON "shift_assignments"("organizationId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "shift_assignments_organizationId_effectiveFrom_effectiveTo_idx" ON "shift_assignments"("organizationId", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE INDEX "shift_assignments_organizationId_shiftTemplateId_idx" ON "shift_assignments"("organizationId", "shiftTemplateId");

-- CreateIndex
CREATE UNIQUE INDEX "shift_assignments_id_organizationId_key" ON "shift_assignments"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "shift_templates" ADD CONSTRAINT "shift_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_shiftTemplateId_organizationId_fkey" FOREIGN KEY ("shiftTemplateId", "organizationId") REFERENCES "shift_templates"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
