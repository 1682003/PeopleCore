CREATE TYPE "LeaveRequestStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED'
);

CREATE TABLE "leave_types" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "isPaid" BOOLEAN NOT NULL DEFAULT true,
  "annualEntitlementDays" INTEGER NOT NULL DEFAULT 0,
  "maxConsecutiveDays" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "leave_balances" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "leaveTypeId" UUID NOT NULL,
  "year" INTEGER NOT NULL,
  "entitlementDays" INTEGER NOT NULL,
  "usedDays" INTEGER NOT NULL DEFAULT 0,
  "pendingDays" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "leave_balances_nonnegative_check"
    CHECK ("entitlementDays" >= 0 AND "usedDays" >= 0 AND "pendingDays" >= 0)
);

CREATE TABLE "leave_requests" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "leaveTypeId" UUID NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "workingDays" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "leave_requests_valid_range_check"
    CHECK ("endDate" >= "startDate" AND "workingDays" > 0)
);

CREATE UNIQUE INDEX "leave_types_id_organizationId_key"
  ON "leave_types"("id", "organizationId");
CREATE UNIQUE INDEX "leave_types_organizationId_code_key"
  ON "leave_types"("organizationId", "code");
CREATE INDEX "leave_types_organizationId_isActive_idx"
  ON "leave_types"("organizationId", "isActive");

CREATE UNIQUE INDEX "leave_balances_organizationId_employeeId_leaveTypeId_year_key"
  ON "leave_balances"("organizationId", "employeeId", "leaveTypeId", "year");
CREATE UNIQUE INDEX "leave_balances_id_organizationId_key"
  ON "leave_balances"("id", "organizationId");
CREATE INDEX "leave_balances_organizationId_year_idx"
  ON "leave_balances"("organizationId", "year");

CREATE UNIQUE INDEX "leave_requests_id_organizationId_key"
  ON "leave_requests"("id", "organizationId");
CREATE INDEX "leave_requests_organizationId_employeeId_status_idx"
  ON "leave_requests"("organizationId", "employeeId", "status");
CREATE INDEX "leave_requests_organizationId_startDate_endDate_idx"
  ON "leave_requests"("organizationId", "startDate", "endDate");

ALTER TABLE "leave_types"
  ADD CONSTRAINT "leave_types_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "leave_balances"
  ADD CONSTRAINT "leave_balances_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "leave_balances"
  ADD CONSTRAINT "leave_balances_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId")
  REFERENCES "Employee"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "leave_balances"
  ADD CONSTRAINT "leave_balances_leaveTypeId_organizationId_fkey"
  FOREIGN KEY ("leaveTypeId", "organizationId")
  REFERENCES "leave_types"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_requests_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_requests_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId")
  REFERENCES "Employee"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_requests_leaveTypeId_organizationId_fkey"
  FOREIGN KEY ("leaveTypeId", "organizationId")
  REFERENCES "leave_types"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;