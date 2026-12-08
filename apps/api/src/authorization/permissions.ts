import { UserRole } from "@prisma/client";

export const PERMISSIONS = [
  "employee:read:self",
  "employee:read:team",
  "employee:read:organization",
  "employee:create",
  "employee:update",
  "employee:deactivate",
  "organization:read",
  "organization:manage",
  "department:read",
  "department:manage",
  "onboarding:manage",
  "documents:manage",
  "documents:verify",
  "attendance:read:self",
  "attendance:write:self",
  "attendance:read:team",
  "attendance:manage",
  "shift:manage",
  "shift:read:organization",
  "shift:read:self",
  "leave:request",
  "leave:read:self",
  "leave:read:team",
  "leave:approve",
  "leave:manage",
  "payroll:read:self",
  "payroll:read:organization",
  "payroll:manage",
  "payroll:process",
  "performance:read:self",
  "performance:read:team",
  "performance:manage",
  "audit:read",
  "user:manage",
  "reports:read",
  "analytics:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const employeePermissions: Permission[] = [
  "employee:read:self",
  "attendance:read:self",
  "attendance:write:self",
  "shift:read:self",
  "leave:request",
  "leave:read:self",
  "payroll:read:self",
  "performance:read:self",
];

const managerPermissions: Permission[] = [
  ...employeePermissions,
  "employee:read:team",
  "attendance:read:team",
  "leave:read:team",
  "leave:approve",
  "performance:read:team",
  "reports:read",
];

const hrPermissions: Permission[] = [
  ...employeePermissions,
  "employee:read:team",
  "employee:read:organization",
  "employee:create",
  "employee:update",
  "employee:deactivate",
  "organization:read",
  "department:read",
  "department:manage",
  "onboarding:manage",
  "documents:manage",
  "documents:verify",
  "attendance:read:team",
  "attendance:manage",
  "shift:read:organization",
  "shift:manage",
  "leave:read:team",
  "leave:approve",
  "leave:manage",
  "performance:read:team",
  "performance:manage",
  "audit:read",
  "user:manage",
  "reports:read",
  "analytics:read",
];

const payrollPermissions: Permission[] = [
  "employee:read:organization",
  "payroll:read:self",
  "payroll:read:organization",
  "payroll:manage",
  "payroll:process",
  "audit:read",
  "reports:read",
  "analytics:read",
];

const administratorPermissions: Permission[] = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  EMPLOYEE: employeePermissions,
  MANAGER: managerPermissions,
  HR_OFFICER: hrPermissions,
  PAYROLL_SPECIALIST: payrollPermissions,
  ADMINISTRATOR: administratorPermissions,
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function getPermissions(role: UserRole): readonly Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
