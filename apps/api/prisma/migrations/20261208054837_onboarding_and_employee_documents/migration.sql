-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OnboardingTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "EmployeeDocumentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EmployeeDocumentCategory" AS ENUM ('IDENTITY', 'ADDRESS', 'EDUCATION', 'EMPLOYMENT', 'TAX', 'BANK', 'CONTRACT', 'OTHER');

-- CreateTable
CREATE TABLE "OnboardingRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "startDate" DATE,
    "targetDate" DATE,
    "completedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingTask" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "onboardingRecordId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "OnboardingTaskStatus" NOT NULL DEFAULT 'PENDING',
    "dueDate" DATE,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeDocument" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "uploadedByUserId" UUID NOT NULL,
    "verifiedByUserId" UUID,
    "category" "EmployeeDocumentCategory" NOT NULL,
    "name" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL DEFAULT 'PRIVATE',
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "checksumSha256" TEXT,
    "status" "EmployeeDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "verificationNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnboardingRecord_organizationId_status_idx" ON "OnboardingRecord"("organizationId", "status");

-- CreateIndex
CREATE INDEX "OnboardingRecord_organizationId_targetDate_idx" ON "OnboardingRecord"("organizationId", "targetDate");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingRecord_employeeId_organizationId_key" ON "OnboardingRecord"("employeeId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingRecord_id_organizationId_key" ON "OnboardingRecord"("id", "organizationId");

-- CreateIndex
CREATE INDEX "OnboardingTask_organizationId_employeeId_status_idx" ON "OnboardingTask"("organizationId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "OnboardingTask_organizationId_dueDate_idx" ON "OnboardingTask"("organizationId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingTask_id_organizationId_key" ON "OnboardingTask"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EmployeeDocument_organizationId_employeeId_status_idx" ON "EmployeeDocument"("organizationId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "EmployeeDocument_organizationId_category_idx" ON "EmployeeDocument"("organizationId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeDocument_id_organizationId_key" ON "EmployeeDocument"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeDocument_organizationId_storageKey_key" ON "EmployeeDocument"("organizationId", "storageKey");

-- AddForeignKey
ALTER TABLE "OnboardingRecord" ADD CONSTRAINT "OnboardingRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingRecord" ADD CONSTRAINT "OnboardingRecord_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingTask" ADD CONSTRAINT "OnboardingTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingTask" ADD CONSTRAINT "OnboardingTask_onboardingRecordId_organizationId_fkey" FOREIGN KEY ("onboardingRecordId", "organizationId") REFERENCES "OnboardingRecord"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingTask" ADD CONSTRAINT "OnboardingTask_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_uploadedByUserId_organizationId_fkey" FOREIGN KEY ("uploadedByUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_verifiedByUserId_organizationId_fkey" FOREIGN KEY ("verifiedByUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
