CREATE TYPE "PayrollRunStatus" AS ENUM (
    'PROCESSING',
    'COMPLETED',
    'FAILED'
);

CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'PROCESSING',
    "idempotencyKey" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "employeeCount" INTEGER NOT NULL DEFAULT 0,
    "totalGross" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalDeductions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalNet" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdByUserId" UUID NOT NULL,
    "processedAt" TIMESTAMP(3),
    "failureMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payroll_runs_period_check"
        CHECK ("periodStart" <= "periodEnd"),
    CONSTRAINT "payroll_runs_employee_count_check"
        CHECK ("employeeCount" >= 0)
);

CREATE TABLE "payroll_records" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "payrollRunId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "salaryAssignmentId" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "basicSalary" DECIMAL(14,2) NOT NULL,
    "grossEarnings" DECIMAL(14,2) NOT NULL,
    "totalDeductions" DECIMAL(14,2) NOT NULL,
    "netPay" DECIMAL(14,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payroll_records_amounts_check"
        CHECK (
            "basicSalary" >= 0
            AND "grossEarnings" >= 0
            AND "totalDeductions" >= 0
        )
);

CREATE UNIQUE INDEX "payroll_runs_id_organizationId_key"
ON "payroll_runs"("id", "organizationId");

CREATE UNIQUE INDEX "payroll_runs_organizationId_periodStart_periodEnd_key"
ON "payroll_runs"("organizationId", "periodStart", "periodEnd");

CREATE UNIQUE INDEX "payroll_runs_organizationId_idempotencyKey_key"
ON "payroll_runs"("organizationId", "idempotencyKey");

CREATE INDEX "payroll_runs_organizationId_status_createdAt_idx"
ON "payroll_runs"("organizationId", "status", "createdAt");

CREATE INDEX "payroll_runs_organizationId_periodStart_periodEnd_idx"
ON "payroll_runs"("organizationId", "periodStart", "periodEnd");

CREATE UNIQUE INDEX "payroll_records_payrollRunId_employeeId_key"
ON "payroll_records"("payrollRunId", "employeeId");

CREATE UNIQUE INDEX "payroll_records_id_organizationId_key"
ON "payroll_records"("id", "organizationId");

CREATE INDEX "payroll_records_organizationId_employeeId_createdAt_idx"
ON "payroll_records"("organizationId", "employeeId", "createdAt");

CREATE INDEX "payroll_records_organizationId_payrollRunId_idx"
ON "payroll_records"("organizationId", "payrollRunId");

ALTER TABLE "payroll_runs"
ADD CONSTRAINT "payroll_runs_organizationId_fkey"
FOREIGN KEY ("organizationId")
REFERENCES "Organization"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_runs"
ADD CONSTRAINT "payroll_runs_createdByUserId_organizationId_fkey"
FOREIGN KEY ("createdByUserId", "organizationId")
REFERENCES "User"("id", "organizationId")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_records"
ADD CONSTRAINT "payroll_records_organizationId_fkey"
FOREIGN KEY ("organizationId")
REFERENCES "Organization"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_records"
ADD CONSTRAINT "payroll_records_payrollRunId_organizationId_fkey"
FOREIGN KEY ("payrollRunId", "organizationId")
REFERENCES "payroll_runs"("id", "organizationId")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_records"
ADD CONSTRAINT "payroll_records_employeeId_organizationId_fkey"
FOREIGN KEY ("employeeId", "organizationId")
REFERENCES "Employee"("id", "organizationId")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_records"
ADD CONSTRAINT "payroll_records_salaryAssignmentId_organizationId_fkey"
FOREIGN KEY ("salaryAssignmentId", "organizationId")
REFERENCES "salary_assignments"("id", "organizationId")
ON DELETE RESTRICT ON UPDATE CASCADE;
