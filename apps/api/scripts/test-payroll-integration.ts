import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/auth/auth.crypto";

const BASE = "http://localhost:4202";
const ADMIN_EMAIL = "attendance-admin-qa-51c40512f3@example.test";
const EMPLOYEE_EMAIL = "attendance-qa-51c40512f3@example.test";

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

  const result = await response.json();
  return { status: response.status, result };
}

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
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
  assert(admin!.role === "ADMINISTRATOR", "QA administrator role mismatch.");
  assert(employee!.role === "EMPLOYEE", "QA employee role mismatch.");
  assert(employee!.status === "ACTIVE", "QA employee is not active.");
  assert(Boolean(employee!.employeeId), "QA employee has no employee record.");

  const originalAdminHash = admin!.passwordHash;
  const originalEmployeeHash = employee!.passwordHash;

  const adminPassword = crypto.randomBytes(32).toString("base64url");
  const employeePassword = crypto.randomBytes(32).toString("base64url");

  let adminToken: string | undefined;
  let employeeToken: string | undefined;

  const componentIds: string[] = [];
  const structureIds: string[] = [];
  const assignmentIds: string[] = [];

  const code = `PAYQA${crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase()}`;

  const originalConfiguration =
    await prisma.payrollConfiguration.findUnique({
      where: { organizationId: organization!.id },
    });

  let completed = false;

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
    adminToken = adminLogin.result.data?.accessToken;
    assert(typeof adminToken === "string", "Admin access token missing.");

    console.log("3. Testing employee login...");

    const employeeLogin = await api("/auth/login", "POST", undefined, {
      organizationSlug: organization!.slug,
      email: EMPLOYEE_EMAIL,
      password: employeePassword,
    });

    assert(employeeLogin.status === 200, "Employee login failed.");
    employeeToken = employeeLogin.result.data?.accessToken;
    assert(typeof employeeToken === "string", "Employee access token missing.");

    console.log("4. Testing payroll configuration...");

    const configGet = await api("/payroll/configuration", "GET", adminToken);
    assert(configGet.status === 200, "Payroll configuration GET failed.");

    const invalidPf = await api("/payroll/configuration", "PUT", adminToken, {
      providentFundEnabled: true,
      providentFundRate: null,
    });

    assert(invalidPf.status === 400, "PF without a rate was not rejected.");

    const configSave = await api("/payroll/configuration", "PUT", adminToken, {
      currency: "INR",
      payFrequency: "MONTHLY",
      payDay: 28,
      financialYearStartMonth: 4,
      providentFundEnabled: true,
      providentFundRate: 12,
      employerProvidentFundRate: 12,
      professionalTaxEnabled: true,
      taxDeductionEnabled: true,
      notes: "Automated Batch 12 integration test",
    });

    assert(configSave.status === 200, "Payroll configuration save failed.");

    const partialConfig = await api("/payroll/configuration", "PUT", adminToken, {
      notes: "Batch 12 partial update verification",
    });

    assert(partialConfig.status === 200, "Partial configuration update failed.");
    assert(
      partialConfig.result.data?.providentFundEnabled === true,
      "Partial update unexpectedly changed PF enabled state."
    );
    assert(
      Number(partialConfig.result.data?.providentFundRate) === 12,
      "Partial update unexpectedly changed PF rate."
    );

    console.log("PASS: Configuration read, update, PF validation and partial update.");

    console.log("5. Testing salary component validation and creation...");

    const fixedComponent = await api("/payroll/components", "POST", adminToken, {
      name: "QA Basic Salary",
      code: `${code}_BASIC`,
      description: "Automated integration test",
      category: "EARNING",
      calculationType: "FIXED",
      isTaxable: true,
      isStatutory: false,
    });

    assert(
      fixedComponent.status === 201,
      `Fixed component creation failed: ${fixedComponent.result.message}`
    );

    const fixedId = fixedComponent.result.data?.id;
    assert(typeof fixedId === "string", "Fixed component ID missing.");
    componentIds.push(fixedId);

    const percentageComponent = await api("/payroll/components", "POST", adminToken, {
      name: "QA Provident Fund",
      code: `${code}_PF`,
      description: "Automated percentage component",
      category: "DEDUCTION",
      calculationType: "PERCENTAGE",
      percentageBase: "BASIC",
      isTaxable: false,
      isStatutory: true,
    });

    assert(
      percentageComponent.status === 201,
      `Percentage component creation failed: ${percentageComponent.result.message}`
    );

    const percentageId = percentageComponent.result.data?.id;
    assert(typeof percentageId === "string", "Percentage component ID missing.");
    componentIds.push(percentageId);

    const duplicate = await api("/payroll/components", "POST", adminToken, {
      name: "Duplicate QA Basic",
      code: `${code}_BASIC`,
      category: "EARNING",
      calculationType: "FIXED",
    });

    assert(duplicate.status === 409, "Duplicate component code was not rejected.");

    const invalidPercentage = await api("/payroll/components", "POST", adminToken, {
      name: "Invalid QA Percentage",
      code: `${code}_INVALID`,
      category: "DEDUCTION",
      calculationType: "PERCENTAGE",
    });

    assert(
      invalidPercentage.status === 400,
      "Percentage component without a base was not rejected."
    );

    const invalidFixed = await api("/payroll/components", "POST", adminToken, {
      name: "Invalid QA Fixed",
      code: `${code}_INVALID2`,
      category: "EARNING",
      calculationType: "FIXED",
      percentageBase: "BASIC",
    });

    assert(invalidFixed.status === 400, "Fixed component with percentage base was not rejected.");

    const componentList = await api("/payroll/components", "GET", adminToken);
    assert(componentList.status === 200, "Component listing failed.");
    assert(
      Array.isArray(componentList.result.data) &&
      componentList.result.data.some((item: any) => item.id === fixedId),
      "Created component missing from component listing."
    );

    const componentUpdate = await api(
      `/payroll/components/${fixedId}`,
      "PATCH",
      adminToken,
      { description: "Updated QA description", isTaxable: false }
    );

    assert(componentUpdate.status === 200, "Component update failed.");
    assert(
      componentUpdate.result.data?.isTaxable === false,
      "Component taxable flag did not update."
    );

    console.log("PASS: Component CRUD, duplicate protection and calculation validation.");

    console.log("6. Testing salary structure creation and validation...");

    const invalidStructure = await api("/payroll/structures", "POST", adminToken, {
      name: "Invalid QA Structure",
      code: `${code}_BAD`,
      components: [{ componentId: fixedId, fixedAmount: 0 }],
    });

    assert(invalidStructure.status === 400, "Zero fixed amount was not rejected.");

    const invalidPercentageStructure = await api("/payroll/structures", "POST", adminToken, {
      name: "Invalid QA Percentage Structure",
      code: `${code}_BAD2`,
      components: [{ componentId: percentageId, percentage: 101 }],
    });

    assert(
      invalidPercentageStructure.status === 400,
      "Percentage above 100 was not rejected."
    );

    const mismatchStructure = await api("/payroll/structures", "POST", adminToken, {
      name: "Invalid QA Mismatch",
      code: `${code}_BAD3`,
      components: [{ componentId: fixedId, percentage: 10 }],
    });

    assert(
      mismatchStructure.status === 400,
      "Calculation type mismatch was not rejected."
    );

    const duplicateStructure = await api("/payroll/structures", "POST", adminToken, {
      name: "Invalid QA Duplicate",
      code: `${code}_BAD4`,
      components: [
        { componentId: fixedId, fixedAmount: 10000 },
        { componentId: fixedId, fixedAmount: 20000 },
      ],
    });

    assert(
      duplicateStructure.status === 400,
      "Duplicate component in structure was not rejected."
    );

    const structureResponse = await api("/payroll/structures", "POST", adminToken, {
      name: "QA Monthly Salary Structure",
      code: `${code}_STRUCT`,
      version: 1,
      description: "Automated Batch 12 test structure",
      currency: "INR",
      components: [{ componentId: fixedId, fixedAmount: 30000 }],
    });

    assert(
      structureResponse.status === 201,
      `Structure creation failed: ${structureResponse.result.message}`
    );

    const structureId = structureResponse.result.data?.id;
    assert(typeof structureId === "string", "Structure ID missing.");
    structureIds.push(structureId);

    const addComponent = await api(
      `/payroll/structures/${structureId}/components`,
      "POST",
      adminToken,
      { componentId: percentageId, percentage: 12 }
    );

    assert(addComponent.status === 201, "Adding structure component failed.");

    const structureList = await api("/payroll/structures", "GET", adminToken);
    assert(structureList.status === 200, "Structure listing failed.");

    const removeComponent = await api(
      `/payroll/structures/${structureId}/components/${percentageId}`,
      "DELETE",
      adminToken
    );

    assert(removeComponent.status === 200, "Removing structure component failed.");

    console.log("PASS: Structure creation, validation, component addition and removal.");

    console.log("7. Testing employee permissions...");

    const employeeAssignments = await api(
      "/payroll/assignments/me",
      "GET",
      employeeToken
    );

    assert(
      employeeAssignments.status === 200,
      `Employee self-assignment access failed: ${employeeAssignments.result.message}`
    );

    const employeeOrgAssignments = await api(
      "/payroll/assignments",
      "GET",
      employeeToken
    );

    assert(
      employeeOrgAssignments.status === 403,
      "Employee was able to read organization-wide assignments."
    );

    const employeeConfigUpdate = await api(
      "/payroll/configuration",
      "PUT",
      employeeToken,
      { notes: "Unauthorized update" }
    );

    assert(
      employeeConfigUpdate.status === 403,
      "Employee was able to modify payroll configuration."
    );

    const employeeComponentCreate = await api(
      "/payroll/components",
      "POST",
      employeeToken,
      {
        name: "Unauthorized component",
        code: `${code}_UNAUTH`,
        category: "EARNING",
        calculationType: "FIXED",
      }
    );

    assert(
      employeeComponentCreate.status === 403,
      "Employee was able to create salary components."
    );

    console.log("PASS: Employee self-access and organization-level permission restrictions.");

    console.log("8. Testing salary assignments...");

    const baseDate = new Date();
    baseDate.setUTCDate(baseDate.getUTCDate() + 30);
    const startDate = dateString(baseDate);

    const endDateObject = new Date(baseDate);
    endDateObject.setUTCDate(endDateObject.getUTCDate() + 30);
    const endDate = dateString(endDateObject);

    const candidates = await prisma.employee.findMany({
      where: {
        organizationId: organization!.id,
        employmentStatus: "ACTIVE",
      },
      select: { id: true },
    });

    let assignmentEmployeeId: string | undefined;

    const qaEmployeeId = employee!.employeeId!;
    const orderedCandidates = [...candidates].sort(
      (a, b) => Number(b.id === qaEmployeeId) - Number(a.id === qaEmployeeId)
    );

    for (const candidate of orderedCandidates) {
      const overlap = await prisma.salaryAssignment.findFirst({
        where: {
          organizationId: organization!.id,
          employeeId: candidate.id,
          status: "ACTIVE",
          effectiveFrom: { lte: endDateObject },
          OR: [
            { effectiveTo: null },
            { effectiveTo: { gte: baseDate } },
          ],
        },
        select: { id: true },
      });

      if (!overlap) {
        assignmentEmployeeId = candidate.id;
        break;
      }
    }

    if (assignmentEmployeeId) {
      const assignment = await api("/payroll/assignments", "POST", adminToken, {
        employeeId: assignmentEmployeeId,
        salaryStructureId: structureId,
        effectiveFrom: startDate,
        effectiveTo: endDate,
        notes: "Automated Batch 12 assignment test",
      });

      assert(
        assignment.status === 201,
        `Assignment creation failed: ${assignment.result.message}`
      );

      const assignmentId = assignment.result.data?.id;
      assert(typeof assignmentId === "string", "Assignment ID missing.");
      assignmentIds.push(assignmentId);

      console.log("8A. Testing authenticated payroll calculations...");

      const adminCalculation = await api(
        `/payroll/calculate/${assignmentEmployeeId}`,
        "POST",
        adminToken,
        { asOf: startDate }
      );

      assert(
        adminCalculation.status === 200,
        `Administrator payroll calculation failed: ${adminCalculation.result.message}`
      );

      const calculationData = adminCalculation.result.data?.calculation;
      const summary = calculationData?.summary;

      assert(
        typeof summary?.basicSalary === "string" &&
        typeof summary?.grossEarnings === "string" &&
        typeof summary?.totalDeductions === "string" &&
        typeof summary?.netPay === "string",
        "Calculation response is missing decimal-string financial totals."
      );

      assert(
        Array.isArray(calculationData?.earnings) &&
        Array.isArray(calculationData?.deductions),
        "Calculation response is missing earnings or deductions."
      );

      assert(
        adminCalculation.result.data?.assignmentId === assignmentId,
        "Calculation response returned an unexpected assignment."
      );

      const invalidCalculationDate = await api(
        `/payroll/calculate/${assignmentEmployeeId}`,
        "POST",
        adminToken,
        { asOf: "2026-02-31" }
      );

      assert(
        invalidCalculationDate.status === 400,
        "Invalid calculation date was not rejected."
      );

      const invalidCalculationId = await api(
        "/payroll/calculate/not-a-uuid",
        "POST",
        adminToken,
        { asOf: startDate }
      );

      assert(
        invalidCalculationId.status === 400,
        "Malformed calculation employee ID was not rejected."
      );

      const missingAssignmentCalculation = await api(
        `/payroll/calculate/${assignmentEmployeeId}`,
        "POST",
        adminToken,
        { asOf: "1900-01-01" }
      );

      assert(
        missingAssignmentCalculation.status === 404,
        "Calculation without an effective salary assignment was not rejected."
      );

      const unauthorizedCalculation = await api(
        `/payroll/calculate/${assignmentEmployeeId}`,
        "POST",
        employeeToken,
        { asOf: startDate }
      );

      assert(
        unauthorizedCalculation.status === 403,
        "Employee was able to calculate another employee's payroll."
      );

      if (assignmentEmployeeId === qaEmployeeId) {
        const selfCalculation = await api(
          "/payroll/calculate/me",
          "POST",
          employeeToken,
          { asOf: startDate }
        );

        assert(
          selfCalculation.status === 200,
          `Employee self-calculation failed: ${selfCalculation.result.message}`
        );

        assert(
          selfCalculation.result.data?.employeeId === qaEmployeeId,
          "Self-calculation returned the wrong employee."
        );

        assert(
          selfCalculation.result.data?.assignmentId === assignmentId,
          "Self-calculation returned the wrong salary assignment."
        );

        console.log("PASS: Employee self-calculation and administrator calculation.");
      } else {
        console.log(
          "SKIP: QA employee already has an overlapping assignment; self-calculation data was preserved."
        );
      }

      console.log(
        "PASS: Admin calculation, decimal output, invalid date, invalid ID, missing assignment and RBAC."
      );

      const overlapAttempt = await api("/payroll/assignments", "POST", adminToken, {
        employeeId: assignmentEmployeeId,
        salaryStructureId: structureId,
        effectiveFrom: startDate,
        effectiveTo: endDate,
      });

      assert(
        overlapAttempt.status === 409,
        "Overlapping salary assignment was not rejected."
      );

      const assignmentList = await api("/payroll/assignments", "GET", adminToken);
      assert(assignmentList.status === 200, "Organization assignment listing failed.");

      const endAssignment = await api(
        `/payroll/assignments/${assignmentId}/end`,
        "PATCH",
        adminToken,
        { effectiveTo: endDate }
      );

      assert(
        endAssignment.status === 200,
        `Ending salary assignment failed: ${endAssignment.result.message}`
      );

      assert(
        endAssignment.result.data?.status === "ENDED",
        "Assignment status did not change to ENDED."
      );

      console.log("PASS: Assignment creation, listing, overlap protection and ending.");
    } else {
      console.log(
        "SKIP: No active employee without an overlapping assignment was available; existing assignments were preserved."
      );
    }

    console.log("9. Testing malformed and missing resource IDs...");

    const invalidComponentId = await api(
      "/payroll/components/not-a-uuid",
      "PATCH",
      adminToken,
      { isActive: false }
    );

    assert(invalidComponentId.status === 400, "Malformed component ID was not rejected.");

    const missingAssignment = await api(
      `/payroll/assignments/${crypto.randomUUID()}/end`,
      "PATCH",
      adminToken,
      { effectiveTo: endDate }
    );

    assert(missingAssignment.status === 404, "Missing assignment was not rejected.");

    console.log("PASS: Invalid and missing resource handling.");

    completed = true;
    console.log("\nALL BATCH 13 PAYROLL INTEGRATION CHECKS PASSED.");
  } finally {
    console.log("\nCleaning up Batch 13 QA data...");

    for (const assignmentId of assignmentIds) {
      await prisma.salaryAssignment.deleteMany({
        where: {
          id: assignmentId,
          organizationId: organization!.id,
        },
      });
    }

    for (const structureId of structureIds) {
      await prisma.salaryStructureComponent.deleteMany({
        where: {
          structureId,
          organizationId: organization!.id,
        },
      });

      await prisma.salaryAssignment.deleteMany({
        where: {
          salaryStructureId: structureId,
          organizationId: organization!.id,
        },
      });

      await prisma.salaryStructure.deleteMany({
        where: {
          id: structureId,
          organizationId: organization!.id,
        },
      });
    }

    for (const componentId of componentIds) {
      await prisma.salaryComponent.deleteMany({
        where: {
          id: componentId,
          organizationId: organization!.id,
        },
      });
    }

    if (originalConfiguration) {
      await prisma.payrollConfiguration.update({
        where: { organizationId: organization!.id },
        data: {
          currency: originalConfiguration.currency,
          payFrequency: originalConfiguration.payFrequency,
          payDay: originalConfiguration.payDay,
          financialYearStartMonth: originalConfiguration.financialYearStartMonth,
          providentFundEnabled: originalConfiguration.providentFundEnabled,
          providentFundRate: originalConfiguration.providentFundRate,
          employerProvidentFundRate: originalConfiguration.employerProvidentFundRate,
          professionalTaxEnabled: originalConfiguration.professionalTaxEnabled,
          taxDeductionEnabled: originalConfiguration.taxDeductionEnabled,
          notes: originalConfiguration.notes,
        },
      });
    } else {
      await prisma.payrollConfiguration.deleteMany({
        where: { organizationId: organization!.id },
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

    console.log("QA data cleanup completed. Original credentials restored.");
  }

  if (!completed) {
    throw new Error("Batch 13 payroll integration test did not complete.");
  }
}

main()
  .catch(error => {
    console.error("BATCH 13 PAYROLL TEST FAILED:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });