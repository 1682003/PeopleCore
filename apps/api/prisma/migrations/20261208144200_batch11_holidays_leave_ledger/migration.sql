-- CreateEnum
CREATE TYPE "LeaveBalanceTransactionType" AS ENUM ('INITIALIZATION', 'REQUESTED', 'CANCELLED', 'APPROVED', 'REJECTED', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "decisionReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedByUserId" UUID;

-- CreateTable
CREATE TABLE "public_holidays" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balance_transactions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "leaveTypeId" UUID NOT NULL,
    "balanceId" UUID NOT NULL,
    "leaveRequestId" UUID,
    "actorUserId" UUID,
    "type" "LeaveBalanceTransactionType" NOT NULL,
    "entitlementDelta" INTEGER NOT NULL DEFAULT 0,
    "usedDelta" INTEGER NOT NULL DEFAULT 0,
    "pendingDelta" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_balance_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "public_holidays_organizationId_date_isActive_idx" ON "public_holidays"("organizationId", "date", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "public_holidays_organizationId_date_key" ON "public_holidays"("organizationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "public_holidays_id_organizationId_key" ON "public_holidays"("id", "organizationId");

-- CreateIndex
CREATE INDEX "leave_balance_transactions_organizationId_employeeId_create_idx" ON "leave_balance_transactions"("organizationId", "employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "leave_balance_transactions_organizationId_balanceId_created_idx" ON "leave_balance_transactions"("organizationId", "balanceId", "createdAt");

-- CreateIndex
CREATE INDEX "leave_balance_transactions_organizationId_leaveRequestId_idx" ON "leave_balance_transactions"("organizationId", "leaveRequestId");

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_reviewedByUserId_organizationId_fkey" FOREIGN KEY ("reviewedByUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_employeeId_organizationId_fkey" FOREIGN KEY ("employeeId", "organizationId") REFERENCES "Employee"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_leaveTypeId_organizationId_fkey" FOREIGN KEY ("leaveTypeId", "organizationId") REFERENCES "leave_types"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_balanceId_organizationId_fkey" FOREIGN KEY ("balanceId", "organizationId") REFERENCES "leave_balances"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_leaveRequestId_organizationId_fkey" FOREIGN KEY ("leaveRequestId", "organizationId") REFERENCES "leave_requests"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_actorUserId_organizationId_fkey" FOREIGN KEY ("actorUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
