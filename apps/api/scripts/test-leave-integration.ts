import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/auth/auth.crypto";

const BASE = "http://localhost:4202";
const ADMIN_EMAIL = "attendance-admin-qa-51c40512f3@example.test";
const EMPLOYEE_EMAIL = "attendance-qa-51c40512f3@example.test";

type ApiResult = {
  success?: boolean;
  data?: Record<string, unknown> | Array<Record<string, unknown>>;
  message?: string;
};

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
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

  const result = await response.json() as ApiResult;
  return { status: response.status, result };
}

async function main() {
  const organization = await prisma.organization.findUnique({
    where: { slug: "peoplecore-demo" },
  });

  assert(Boolean(organization), "Demo organization not found.");

  const admin = await prisma.user.findFirst({
    where: {
      organizationId: organization!.id,
      email: ADMIN_EMAIL,
    },
  });

  const employee = await prisma.user.findFirst({
    where: {
      organizationId: organization!.id,
      email: EMPLOYEE_EMAIL,
    },
  });

  assert(Boolean(admin), "QA administrator not found.");
  assert(Boolean(employee), "QA employee not found.");
  assert(admin!.role === "ADMINISTRATOR", "QA admin role mismatch.");
  assert(employee!.role === "EMPLOYEE", "QA employee role mismatch.");
  assert(employee!.status === "ACTIVE", "QA employee is not active.");
  assert(Boolean(employee!.employeeId), "QA employee has no employee record.");

  const originalAdminHash = admin!.passwordHash;
  const originalEmployeeHash = employee!.passwordHash;

  const adminPassword = crypto.randomBytes(32).toString("base64url");
  const employeePassword = crypto.randomBytes(32).toString("base64url");

  let adminToken: string | undefined;
  let employeeToken: string | undefined;

  let leaveTypeId: string | undefined;
  let balanceId: string | undefined;
  let requestId: string | undefined;

  const code = `QA${Date.now()}`;

  try {
    console.log("1. Preparing isolated QA credentials...");

    await prisma.user.update({
      where: { id: admin!.id },
      data: { passwordHash: await hashPassword(adminPassword) },
    });

    await prisma.user.update({
      where: { id: employee!.id },
      data: { passwordHash: await hashPassword(employeePassword) },
    });

    console.log("2. Testing administrator login...");

    const adminLogin = await api("/auth/login", "POST", undefined, {
      organizationSlug: organization!.slug,
      email: ADMIN_EMAIL,
      password: adminPassword,
    });

    assert(adminLogin.status === 200, "Administrator login failed.");

    const adminData = adminLogin.result.data;
    assert(Boolean(adminData), "Admin login response has no data.");
    assert(typeof adminData!.accessToken === "string", "Admin access token missing.");

    adminToken = adminData!.accessToken as string;

    console.log("3. Testing employee login...");

    const employeeLogin = await api("/auth/login", "POST", undefined, {
      organizationSlug: organization!.slug,
      email: EMPLOYEE_EMAIL,
      password: employeePassword,
    });

    assert(employeeLogin.status === 200, "Employee login failed.");

    const employeeData = employeeLogin.result.data;
    assert(Boolean(employeeData), "Employee login response has no data.");
    assert(typeof employeeData!.accessToken === "string", "Employee access token missing.");

    employeeToken = employeeData!.accessToken as string;

    console.log("4. Creating leave type...");

    const typeResponse = await api("/leave/types", "POST", adminToken, {
      name: "QA Annual Leave",
      code,
      description: "Automated integration test",
      isPaid: true,
      annualEntitlementDays: 20,
      maxConsecutiveDays: 10,
    });

    assert(typeResponse.status === 201, `Leave type creation failed: ${typeResponse.result.message}`);

    leaveTypeId = typeResponse.result.data?.id as string;
    assert(Boolean(leaveTypeId), "Leave type ID missing.");

    console.log("5. Initializing employee balance...");

    const balanceResponse = await api("/leave/balances", "POST", adminToken, {
      employeeId: employee!.employeeId!,
      leaveTypeId,
      year: 2027,
      entitlementDays: 20,
    });

    assert(balanceResponse.status === 201, `Balance creation failed: ${balanceResponse.result.message}`);

    balanceId = balanceResponse.result.data?.id as string;
    assert(Boolean(balanceId), "Balance ID missing.");

    console.log("6. Submitting employee leave request...");

    const requestResponse = await api("/leave/requests", "POST", employeeToken, {
      leaveTypeId,
      startDate: "2027-01-04",
      endDate: "2027-01-05",
      reason: "Automated QA leave request",
    });

    assert(requestResponse.status === 201, `Leave request failed: ${requestResponse.result.message}`);

    requestId = requestResponse.result.data?.id as string;
    assert(Boolean(requestId), "Leave request ID missing.");

    assert(
      requestResponse.result.data?.workingDays === 2,
      "Expected exactly two working days."
    );

    console.log("7. Verifying pending balance...");

    const balanceCheck = await api("/leave/balances/me", "GET", employeeToken);

    assert(balanceCheck.status === 200, "Employee balance lookup failed.");

    const balances = balanceCheck.result.data as Array<Record<string, unknown>>;
    const pendingBalance = balances.find(
      (item) => item.leaveTypeId === leaveTypeId && item.year === 2027
    );

    assert(Boolean(pendingBalance), "Created balance not found.");
    assert(pendingBalance!.pendingDays === 2, "Pending balance should equal 2.");

    console.log("8. Testing overlapping request rejection...");

    const overlap = await api("/leave/requests", "POST", employeeToken, {
      leaveTypeId,
      startDate: "2027-01-04",
      endDate: "2027-01-05",
      reason: "Duplicate overlapping request",
    });

    assert(overlap.status === 409, `Expected overlap rejection 409, got ${overlap.status}.`);

    console.log("9. Cancelling pending leave request...");

    const cancellation = await api(
      `/leave/requests/${requestId}/cancel`,
      "PATCH",
      employeeToken
    );

    assert(cancellation.status === 200, "Leave cancellation failed.");
    assert(
      cancellation.result.data?.status === "CANCELLED",
      "Request was not marked CANCELLED."
    );

    console.log("10. Verifying balance restoration...");

    const restored = await api("/leave/balances/me", "GET", employeeToken);

    const restoredBalances = restored.result.data as Array<Record<string, unknown>>;
    const restoredBalance = restoredBalances.find(
      (item) => item.leaveTypeId === leaveTypeId && item.year === 2027
    );

    assert(restoredBalance?.pendingDays === 0, "Pending balance was not restored.");

    console.log("11. Verifying employee request listing...");

    const employeeRequests = await api("/leave/requests/me", "GET", employeeToken);

    assert(employeeRequests.status === 200, "Employee request listing failed.");

    const employeeRequestList = employeeRequests.result.data as Array<Record<string, unknown>>;

    assert(
      employeeRequestList.some((item) => item.id === requestId),
      "Created request missing from employee listing."
    );

    console.log("12. Verifying administrator request listing...");

    const adminRequests = await api("/leave/requests", "GET", adminToken);

    assert(adminRequests.status === 200, "Administrator request listing failed.");

    const adminRequestList = adminRequests.result.data as Array<Record<string, unknown>>;

    assert(
      adminRequestList.some((item) => item.id === requestId),
      "Created request missing from administrator listing."
    );

    console.log("\nALL 12 LEAVE INTEGRATION CHECKS PASSED.");
  } finally {
    console.log("\nCleaning up QA test data...");

    if (employeeToken) {
      try {
        await api("/auth/logout", "POST", employeeToken);
      } catch {
        console.log("Employee logout could not be confirmed.");
      }
    }

    if (adminToken) {
      try {
        await api("/auth/logout", "POST", adminToken);
      } catch {
        console.log("Admin logout could not be confirmed.");
      }
    }

    if (requestId || balanceId) {
  await prisma.leaveBalanceTransaction.deleteMany({
    where: {
      OR: [
        ...(requestId ? [{ leaveRequestId: requestId }] : []),
        ...(balanceId ? [{ balanceId }] : []),
      ],
    },
  });
}

if (requestId) {
  await prisma.leaveRequest.deleteMany({
    where: { id: requestId },
  });
}

    if (balanceId) {
      await prisma.leaveBalance.deleteMany({
        where: { id: balanceId },
      });
    }

    if (leaveTypeId) {
      await prisma.leaveType.deleteMany({
        where: { id: leaveTypeId },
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

    console.log("QA credentials restored and test records cleaned.");
  }
}

main()
  .catch((error: unknown) => {
    console.error("\nLEAVE INTEGRATION TEST FAILED:");
    console.error(error instanceof Error ? error.message : "Unknown error.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });