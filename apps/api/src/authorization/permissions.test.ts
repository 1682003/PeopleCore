import test from "node:test";
import assert from "node:assert/strict";
import { UserRole } from "@prisma/client";
import {
  getPermissions,
  hasPermission,
  PERMISSIONS,
} from "./permissions";
import { canAccessEmployee } from "./authorization.middleware";

test("all five roles have explicit permission definitions", () => {
  for (const role of Object.values(UserRole)) {
    assert.ok(Array.isArray(getPermissions(role)));
  }
});

test("employee receives self-service permissions", () => {
  assert.equal(
    hasPermission(UserRole.EMPLOYEE, "leave:request"),
    true
  );

  assert.equal(
    hasPermission(UserRole.EMPLOYEE, "payroll:read:self"),
    true
  );

  assert.equal(
    hasPermission(UserRole.EMPLOYEE, "payroll:process"),
    false
  );

  assert.equal(
    hasPermission(UserRole.EMPLOYEE, "employee:read:organization"),
    false
  );
});

test("manager receives team permissions but not organization-wide HR access", () => {
  assert.equal(
    hasPermission(UserRole.MANAGER, "employee:read:team"),
    true
  );

  assert.equal(
    hasPermission(UserRole.MANAGER, "leave:approve"),
    true
  );

  assert.equal(
    hasPermission(UserRole.MANAGER, "employee:read:organization"),
    false
  );

  assert.equal(
    hasPermission(UserRole.MANAGER, "payroll:process"),
    false
  );
});

test("HR and payroll responsibilities are separated", () => {
  assert.equal(
    hasPermission(UserRole.HR_OFFICER, "employee:create"),
    true
  );

  assert.equal(
    hasPermission(UserRole.HR_OFFICER, "payroll:process"),
    false
  );

  assert.equal(
    hasPermission(UserRole.PAYROLL_SPECIALIST, "payroll:process"),
    true
  );

  assert.equal(
    hasPermission(UserRole.PAYROLL_SPECIALIST, "employee:deactivate"),
    false
  );
});

test("administrator receives all explicitly defined permissions", () => {
  assert.deepEqual(
    [...getPermissions(UserRole.ADMINISTRATOR)].sort(),
    [...PERMISSIONS].sort()
  );
});

const target = {
  id: "employee-2",
  organizationId: "organization-1",
  managerId: "employee-1",
};

test("employee can access their own record", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-1",
        employeeId: "employee-2",
        role: UserRole.EMPLOYEE,
      },
      {
        ...target,
        managerId: null,
      }
    ),
    true
  );
});

test("manager can access a direct report", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-1",
        employeeId: "employee-1",
        role: UserRole.MANAGER,
      },
      target
    ),
    true
  );
});

test("manager cannot access unrelated employees", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-1",
        employeeId: "employee-3",
        role: UserRole.MANAGER,
      },
      target
    ),
    false
  );
});

test("employee cannot access another employee", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-1",
        employeeId: "employee-3",
        role: UserRole.EMPLOYEE,
      },
      target
    ),
    false
  );
});

test("cross-organization access is always denied, including administrators", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-2",
        employeeId: null,
        role: UserRole.ADMINISTRATOR,
      },
      target
    ),
    false
  );
});

test("HR can access employees within their own organization", () => {
  assert.equal(
    canAccessEmployee(
      {
        organizationId: "organization-1",
        employeeId: null,
        role: UserRole.HR_OFFICER,
      },
      target
    ),
    true
  );
});

test("attendance write permissions are correctly assigned", () => {
  assert.equal(hasPermission(UserRole.EMPLOYEE, "attendance:write:self"), true);
  assert.equal(hasPermission(UserRole.MANAGER, "attendance:write:self"), true);
  assert.equal(hasPermission(UserRole.HR_OFFICER, "attendance:write:self"), true);
  assert.equal(hasPermission(UserRole.PAYROLL_SPECIALIST, "attendance:write:self"), false);
  assert.equal(hasPermission(UserRole.ADMINISTRATOR, "attendance:write:self"), true);
});
