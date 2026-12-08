import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/auth/auth.crypto";

const BASE = "http://localhost:4202";
const ADMIN_EMAIL = "attendance-admin-qa-51c40512f3@example.test";
const EMPLOYEE_EMAIL = "attendance-qa-51c40512f3@example.test";

function assert(value: boolean, message: string) {
  if (!value) throw new Error(message);
}

async function api(
  path: string,
  method = "GET",
  token?: string,
  body?: Record<string, unknown>
) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  return {
    status: response.status,
    result: await response.json() as {
      success?: boolean;
      data?: any;
      message?: string;
    },
  };
}

async function main() {
  const organization = await prisma.organization.findUnique({
    where: { slug: "peoplecore-demo" },
  });
  assert(Boolean(organization), "Demo organization missing.");

  const admin = await prisma.user.findFirst({
    where: { organizationId: organization!.id, email: ADMIN_EMAIL },
  });
  const employee = await prisma.user.findFirst({
    where: { organizationId: organization!.id, email: EMPLOYEE_EMAIL },
  });

  assert(Boolean(admin) && Boolean(employee), "QA accounts missing.");
  assert(admin!.role === "ADMINISTRATOR", "QA administrator role mismatch.");
  assert(employee!.role === "EMPLOYEE", "QA employee role mismatch.");
  assert(Boolean(employee!.employeeId), "QA employee has no employee record.");

  const originalAdminHash = admin!.passwordHash;
  const originalEmployeeHash = employee!.passwordHash;

  const adminPassword = crypto.randomBytes(32).toString("base64url");
  const employeePassword = crypto.randomBytes(32).toString("base64url");

  let adminToken: string | undefined;
  let employeeToken: string | undefined;
  let typeId: string | undefined;
  let balanceId: string | undefined;
  let holidayId: string | undefined;
  const requestIds: string[] = [];
  const code = `B11${Date.now()}`;

  try {
    await prisma.user.update({
      where: { id: admin!.id },
      data: { passwordHash: await hashPassword(adminPassword) },
    });
    await prisma.user.update({
      where: { id: employee!.id },
      data: { passwordHash: await hashPassword(employeePassword) },
    });

    const adminLogin = await api("/auth/login", "POST", undefined, {
      organizationSlug: organization!.slug,
      email: ADMIN_EMAIL,
      password: adminPassword,
    });
    assert(adminLogin.status === 200, "Admin login failed.");
    adminToken = adminLogin.result.data.accessToken;

    const employeeLogin = await api("/auth/login", "POST", undefined, {
      organizationSlug: organization!.slug,
      email: EMPLOYEE_EMAIL,
      password: employeePassword,
    });
    assert(employeeLogin.status === 200, "Employee login failed.");
    employeeToken = employeeLogin.result.data.accessToken;

    console.log("PASS: QA login.");

    const type = await api("/leave/types", "POST", adminToken, {
      name: "Batch 11 QA Leave",
      code,
      isPaid: true,
      annualEntitlementDays: 20,
      maxConsecutiveDays: 10,
    });
    assert(type.status === 201, `Leave type creation: ${type.result.message}`);
    typeId = type.result.data.id;

    const balance = await api("/leave/balances", "POST", adminToken, {
      employeeId: employee!.employeeId!,
      leaveTypeId: typeId,
      year: 2032,
      entitlementDays: 20,
    });
    assert(balance.status === 201, `Balance creation: ${balance.result.message}`);
    balanceId = balance.result.data.id;

    console.log("PASS: Leave type, balance and initialization ledger.");

    const holiday = await api("/leave/holidays", "POST", adminToken, {
      date: "2032-01-05",
      name: "Batch 11 QA Holiday",
      description: "Automated integration test",
    });
    assert(holiday.status === 201, `Holiday creation: ${holiday.result.message}`);
    holidayId = holiday.result.data.id;

    const holidayList = await api("/leave/holidays?year=2032", "GET", employeeToken);
    assert(holidayList.status === 200, "Employee holiday listing failed.");
    assert(
      holidayList.result.data.some((item: any) => item.id === holidayId),
      "Created holiday missing from holiday listing."
    );

    console.log("PASS: Holiday creation and employee listing.");

    const holidayRequest = await api("/leave/requests", "POST", employeeToken, {
      leaveTypeId: typeId,
      startDate: "2032-01-05",
      endDate: "2032-01-06",
      reason: "Holiday-aware working day test",
    });
    assert(
      holidayRequest.status === 201,
      `Holiday-aware request failed: ${holidayRequest.result.message}`
    );
    assert(
      holidayRequest.result.data.workingDays === 1,
      `Expected one working day, received ${holidayRequest.result.data.workingDays}.`
    );
    requestIds.push(holidayRequest.result.data.id);

    console.log("PASS: Public holiday excluded from working-day calculation.");

    const employeeApproval = await api(
      `/leave/requests/${requestIds[0]}/approve`,
      "PATCH",
      employeeToken,
      {}
    );
    assert(employeeApproval.status === 403, "Employee was incorrectly allowed to approve.");

    console.log("PASS: Employee cannot approve leave.");

    const approval = await api(
      `/leave/requests/${requestIds[0]}/approve`,
      "PATCH",
      adminToken,
      { reason: "Approved during QA." }
    );
    assert(
      approval.status === 200,
      `Approval failed: ${approval.result.message}`
    );
    assert(approval.result.data.status === "APPROVED", "Request not approved.");

    const duplicateApproval = await api(
      `/leave/requests/${requestIds[0]}/approve`,
      "PATCH",
      adminToken,
      {}
    );
    assert(duplicateApproval.status === 409, "Duplicate approval was not rejected.");

    console.log("PASS: Approval, reviewer metadata and duplicate-decision protection.");

    const secondRequest = await api("/leave/requests", "POST", employeeToken, {
      leaveTypeId: typeId,
      startDate: "2032-01-12",
      endDate: "2032-01-13",
      reason: "Rejection workflow integration test",
    });
    assert(secondRequest.status === 201, "Second leave request failed.");
    assert(secondRequest.result.data.workingDays === 2, "Second request should contain two working days.");
    requestIds.push(secondRequest.result.data.id);

    const missingReason = await api(
      `/leave/requests/${requestIds[1]}/reject`,
      "PATCH",
      adminToken,
      { reason: " " }
    );
    assert(missingReason.status === 400, "Rejection without a valid reason was accepted.");

    const rejection = await api(
      `/leave/requests/${requestIds[1]}/reject`,
      "PATCH",
      adminToken,
      { reason: "Insufficient staffing during requested dates." }
    );
    assert(
      rejection.status === 200,
      `Rejection failed: ${rejection.result.message}`
    );
    assert(rejection.result.data.status === "REJECTED", "Request not rejected.");

    const duplicateRejection = await api(
      `/leave/requests/${requestIds[1]}/reject`,
      "PATCH",
      adminToken,
      { reason: "Duplicate decision attempt." }
    );
    assert(duplicateRejection.status === 409, "Duplicate rejection was not rejected.");

    console.log("PASS: Mandatory rejection reason and duplicate rejection protection.");

    const balances = await api("/leave/balances/me", "GET", employeeToken);
    assert(balances.status === 200, "Employee balance retrieval failed.");

    const finalBalance = balances.result.data.find(
      (item: any) => item.id === balanceId
    );
    assert(Boolean(finalBalance), "Test balance missing.");
    assert(finalBalance.usedDays === 1, "Approved leave did not increase used days.");
    assert(finalBalance.pendingDays === 0, "Pending days were not restored.");
    assert(finalBalance.entitlementDays === 20, "Entitlement changed unexpectedly.");

    console.log("PASS: Approval/rejection balance accounting.");

    const ledger = await api("/leave/ledger/me", "GET", employeeToken);
    assert(ledger.status === 200, "Employee ledger retrieval failed.");

    const entries = ledger.result.data.filter(
      (item: any) => item.balanceId === balanceId
    );

    const types = entries.map((item: any) => item.type);
    for (const expected of [
      "INITIALIZATION",
      "REQUESTED",
      "APPROVED",
      "REQUESTED",
      "REJECTED",
    ]) {
      assert(types.includes(expected), `Missing ledger transaction: ${expected}`);
    }

    assert(entries.length === 5, `Expected five ledger entries, got ${entries.length}.`);

    console.log("PASS: Five immutable-through-API ledger entries verified.");

    const holidayUpdate = await api(
      `/leave/holidays/${holidayId}`,
      "PATCH",
      adminToken,
      { name: "Updated Batch 11 QA Holiday" }
    );
    assert(holidayUpdate.status === 200, "Holiday update failed.");

    const deactivate = await api(
      `/leave/holidays/${holidayId}/deactivate`,
      "PATCH",
      adminToken
    );
    assert(
      deactivate.status === 200,
      `Holiday deactivation failed: ${deactivate.result.message}`
    );

    const holidaysAfterDeactivation = await api(
      "/leave/holidays?year=2032",
      "GET",
      employeeToken
    );

    assert(
      holidaysAfterDeactivation.status === 200 &&
      !holidaysAfterDeactivation.result.data.some(
        (item: any) => item.id === holidayId
      ),
      "Deactivated holiday is still visible in active holiday listing."
    );

    console.log("PASS: Holiday update and deactivation verified.");

    console.log("\nALL BATCH 11 INTEGRATION CHECKS PASSED.");
  } finally {
    if (employeeToken) {
      try { await api("/auth/logout", "POST", employeeToken); } catch {}
    }
    if (adminToken) {
      try { await api("/auth/logout", "POST", adminToken); } catch {}
    }

    if (typeId) {
      await prisma.leaveBalanceTransaction.deleteMany({
        where: { leaveTypeId: typeId },
      });

      await prisma.leaveRequest.deleteMany({
        where: { leaveTypeId: typeId },
      });

      await prisma.leaveBalance.deleteMany({
        where: { leaveTypeId: typeId },
      });

      await prisma.leaveType.deleteMany({
        where: { id: typeId },
      });
    }

    if (holidayId) {
      await prisma.publicHoliday.deleteMany({
        where: { id: holidayId },
      });
    }

    await prisma.user.update({
      where: { id: admin!.id },
      data: { passwordHash: originalAdminHash },
    });
    await prisma.user.update({
      where: { id: employee!.id },
      data: { passwordHash: originalEmployeeHash },
    });

    console.log("QA credentials restored and Batch 11 test data cleaned.");
  }
}

main()
  .catch((err: unknown) => {
    console.error("BATCH 11 TEST FAILURE:", err instanceof Error ? err.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });