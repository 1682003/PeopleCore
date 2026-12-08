-- CreateEnum
CREATE TYPE "SalaryComponentCategory" AS ENUM ('EARNING', 'DEDUCTION');

-- CreateEnum
CREATE TYPE "SalaryCalculationType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "SalaryPercentageBase" AS ENUM ('BASIC', 'GROSS');

-- CreateEnum
CREATE TYPE "SalaryAssignmentStatus" AS ENUM ('ACTIVE', 'ENDED', 'CANCELLED');

-- CreateTable
CREATE TABLE "payroll_configurations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payFrequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "payDay" INTEGER NOT NULL DEFAULT 28,
    "financialYearStartMonth" INTEGER NOT NULL DEFAULT 4,
    "providentFundEnabled" BOOLEAN NOT NULL DEFAULT false,
    "providentFundRate" DECIMAL(7,4),
    "employerProvidentFundRate" DECIMAL(7,4),
    "professionalTaxEnabled" BOOLEAN NOT NULL DEFAULT false,
    "taxDeductionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_components" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "category" "SalaryComponentCategory" NOT NULL,
    "calculationType" "SalaryCalculationType" NOT NULL,
    "percentageBase" "SalaryPercentageBase",
    "isTaxable" BOOLEAN NOT NULL DEFAULT true,
    "isStatutory" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salary_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structures" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salary_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_components" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "structureId" UUID NOT NULL,
    "componentId" UUID NOT NULL,
    "fixedAmount" DECIMAL(12,2),
    "percentage" DECIMAL(7,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_structure_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "salaryStructureId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "status" "SalaryAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assignedByUserId" UUID,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salary_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_configurations_organizationId_key" ON "payroll_configurations"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_configurations_id_organizationId_key" ON "payroll_configurations"("id", "organizationId");

-- CreateIndex
CREATE INDEX "salary_components_organizationId_category_isActive_idx" ON "salary_components"("organizationId", "category", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "salary_components_id_organizationId_key" ON "salary_components"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "salary_components_organizationId_code_key" ON "salary_components"("organizationId", "code");

-- CreateIndex
CREATE INDEX "salary_structures_organizationId_isActive_idx" ON "salary_structures"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_id_organizationId_key" ON "salary_structures"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_organizationId_code_version_key" ON "salary_structures"("organizationId", "code", "version");

-- CreateIndex
CREATE INDEX "salary_structure_components_organizationId_componentId_idx" ON "salary_structure_components"("organizationId", "componentId");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_components_structureId_componentId_key" ON "salary_structure_components"("structureId", "componentId");

-- CreateIndex
CREATE INDEX "salary_assignments_organizationId_employeeId_status_idx" ON "salary_assignments"("organizationId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "salary_assignments_organizationId_effectiveFrom_effectiveTo_idx" ON "salary_assignments"("organizationId", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE UNIQUE INDEX "salary_assignments_id_organizationId_key" ON "salary_assignments"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "payroll_configurations" ADD CONSTRAINT "payroll_configurations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_components" ADD CONSTRAINT "salary_components_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_components" ADD CONSTRAINT "salary_structure_components_structureId_organizationId_fkey" FOREIGN KEY ("structureId", "organizationId") REFERENCES "salary_structures"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_components" ADD CONSTRAINT "salary_structure_components_componentId_organizationId_fkey" FOREIGN KEY ("componentId", "organizationId") REFERENCES "salary_components"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_assignments" ADD CONSTRAINT "salary_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_assignments" ADD CONSTRAINT "salary_assignments_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_assignments" ADD CONSTRAINT "salary_assignments_salaryStructureId_organizationId_fkey" FOREIGN KEY ("salaryStructureId", "organizationId") REFERENCES "salary_structures"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_assignments" ADD CONSTRAINT "salary_assignments_assignedByUserId_organizationId_fkey" FOREIGN KEY ("assignedByUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
