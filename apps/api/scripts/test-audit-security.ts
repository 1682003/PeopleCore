import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/auth/auth.crypto";

const BASE = "http://localhost:4202";
const ADMIN_EMAIL = "attendance-admin-qa-51c40512f3@example.test";
const EMPLOYEE_EMAIL = "attendance-qa-51c40512f3@example.test";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

async function api(path: string, token?: string) {
  const response = await fetch(`${BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  const text = await response.text();
  let result: any = {};

  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    result = { raw: text };
  }

  return { status: response.status, result };
}

async function waitForAudit(
  actorId: string,
  organizationId: string,
  startedAt: Date
) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const record = await prisma.auditLog.findFirst({
      where: {
        actorId,
        organizationId,
        method: "GET",
        resource: "payroll",
        path: { contains: "/payroll/configuration" },
        createdAt: { gte: startedAt },
      },
      orderBy: { createdAt: "desc" },
    });

    if (record) return record;

    await new Promise(resolve => setTimeout(resolve, 250));
  }

  return null;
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

  assert(Boolean(admin), "QA Administrator not found.");
  assert(Boolean(employee), "QA Employee not found.");
  assert(admin!.role === "ADMINISTRATOR", "Administrator role mismatch.");
  assert(employee!.role === "EMPLOYEE", "Employee role mismatch.");

  const originalAdminHash = admin!.passwordHash;
  const originalEmployeeHash = employee!.passwordHash;

  const adminPassword = crypto.randomBytes(32).toString("base64url");
  const employeePassword = crypto.randomBytes(32).toString("base64url");

  let passed = 0;

  function check(condition: boolean, message: string) {
    assert(condition, message);
    passed++;
    console.log(`PASS ${passed}: ${message}`);
  }

  try {
    console.log("\n===== BATCH 17 AUDIT SECURITY TEST =====");

    await prisma.user.update({
      where: { id: admin!.id },
      data: { passwordHash: await hashPassword(adminPassword) },
    });

    await prisma.user.update({
      where: { id: employee!.id },
      data: { passwordHash: await hashPassword(employeePassword) },
    });

    const adminLogin = await api("/auth/login", undefined);
    // Login uses POST, so perform it separately.
    const adminResponse = await fetch(`${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationSlug: organization!.slug,
        email: ADMIN_EMAIL,
        password: adminPassword,
      }),
    });

    const adminLoginBody = await adminResponse.json();
    const adminToken = adminLoginBody.data?.accessToken;

    check(
      adminResponse.status === 200 && typeof adminToken === "string",
      "Administrator login"
    );

    const employeeResponse = await fetch(`${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationSlug: organization!.slug,
        email: EMPLOYEE_EMAIL,
        password: employeePassword,
      }),
    });

    const employeeLoginBody = await employeeResponse.json();
    const employeeToken = employeeLoginBody.data?.accessToken;

    check(
      employeeResponse.status === 200 &&
      typeof employeeToken === "string",
      "Employee login"
    );

    const unauthenticated = await api("/audit");

    check(
      unauthenticated.status === 401,
      "Unauthenticated audit access rejected with HTTP 401"
    );

    const employeeAudit = await api("/audit", employeeToken);

    check(
      employeeAudit.status === 403,
      "Employee audit access rejected with HTTP 403"
    );

    const startedAt = new Date();

    const payrollRequest = await api(
      "/payroll/configuration",
      adminToken
    );

    check(
      payrollRequest.status === 200,
      "Administrator can access payroll configuration"
    );

    const auditRecord = await waitForAudit(
      admin!.id,
      organization!.id,
      startedAt
    );

    check(
      Boolean(auditRecord),
      "Authenticated business request creates persistent audit record"
    );

    check(
      auditRecord!.organizationId === organization!.id &&
      auditRecord!.actorId === admin!.id,
      "Audit record stores correct organization and actor"
    );

    check(
      auditRecord!.method === "GET" &&
      auditRecord!.resource === "payroll" &&
      auditRecord!.statusCode === 200,
      "Audit record captures method, resource and response status"
    );

    const auditList = await api("/audit?page=1&limit=10", adminToken);

    check(
      auditList.status === 200 &&
      Array.isArray(auditList.result.data) &&
      typeof auditList.result.pagination?.total === "number",
      "Administrator audit listing and pagination"
    );

    const auditDetail = await api(
      `/audit/${auditRecord!.id}`,
      adminToken
    );

    check(
      auditDetail.status === 200 &&
      auditDetail.result.data?.id === auditRecord!.id,
      "Administrator can retrieve an individual audit record"
    );

    const invalidPagination = await api(
      "/audit?page=0",
      adminToken
    );

    check(
      invalidPagination.status === 400,
      "Invalid audit pagination rejected with HTTP 400"
    );

    const invalidId = await api(
      "/audit/not-a-uuid",
      adminToken
    );

    check(
      invalidId.status === 400,
      "Invalid audit record ID rejected with HTTP 400"
    );

    console.log(
      `\nALL ${passed} BATCH 17 SECURITY CHECKS PASSED.`
    );
  } finally {
    await prisma.user.update({
      where: { id: admin!.id },
      data: { passwordHash: originalAdminHash },
    });

    await prisma.user.update({
      where: { id: employee!.id },
      data: { passwordHash: originalEmployeeHash },
    });

    console.log("\nOriginal QA password hashes restored.");
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error("\nBATCH 17 TEST FAILED:", error);
  process.exitCode = 1;
});
