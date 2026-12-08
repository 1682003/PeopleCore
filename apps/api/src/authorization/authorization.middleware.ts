import { NextFunction, Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { hasPermission, Permission } from "./permissions";

function deny(
  res: Response,
  status: number,
  message: string
): void {
  res.status(status).json({
    success: false,
    message,
  });
}

function getAuthenticatedRole(req: Request): UserRole | null {
  const role = req.auth?.role;

  if (
    typeof role !== "string" ||
    !Object.values(UserRole).includes(role as UserRole)
  ) {
    return null;
  }

  return role as UserRole;
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      deny(res, 401, "Authentication required.");
      return;
    }

    const role = getAuthenticatedRole(req);

    if (!role) {
      deny(res, 403, "Invalid user role.");
      return;
    }

    if (!allowedRoles.includes(role)) {
      deny(res, 403, "You do not have the required role.");
      return;
    }

    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      deny(res, 401, "Authentication required.");
      return;
    }

    const role = getAuthenticatedRole(req);

    if (!role || !hasPermission(role, permission)) {
      deny(res, 403, "You do not have permission to perform this action.");
      return;
    }

    next();
  };
}

export interface EmployeeAccessTarget {
  id: string;
  organizationId: string;
  managerId: string | null;
}

export function canAccessEmployee(
  actor: {
    organizationId: string;
    employeeId: string | null;
    role: UserRole;
  },
  target: EmployeeAccessTarget
): boolean {
  // Never allow cross-organization access.
  if (actor.organizationId !== target.organizationId) {
    return false;
  }

  // Organization-level employee access.
  if (hasPermission(actor.role, "employee:read:organization")) {
    return true;
  }

  // Self-access.
  if (
    actor.employeeId === target.id &&
    hasPermission(actor.role, "employee:read:self")
  ) {
    return true;
  }

  // Managers can access their direct reports only.
  if (
    actor.employeeId !== null &&
    target.managerId === actor.employeeId &&
    hasPermission(actor.role, "employee:read:team")
  ) {
    return true;
  }

  return false;
}

export function requireEmployeeAccess(
  parameterName = "employeeId"
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.auth) {
        deny(res, 401, "Authentication required.");
        return;
      }

      const role = getAuthenticatedRole(req);

      if (!role) {
        deny(res, 403, "Invalid user role.");
        return;
      }

      const employeeId = req.params[parameterName];

      if (!employeeId) {
        deny(res, 400, "Employee ID is required.");
        return;
      }

      // Always retrieve the employee inside the authenticated tenant.
      const target = await prisma.employee.findFirst({
        where: {
          id: employeeId,
          organizationId: req.auth.organizationId,
        },
        select: {
          id: true,
          organizationId: true,
          managerId: true,
        },
      });

      if (!target) {
        // Same response for nonexistent and cross-tenant records.
        deny(res, 404, "Employee not found.");
        return;
      }

      const actor = await prisma.user.findFirst({
        where: {
          id: req.auth.userId,
          organizationId: req.auth.organizationId,
        },
        select: {
          employeeId: true,
        },
      });

      if (!actor) {
        deny(res, 403, "User access could not be verified.");
        return;
      }

      const allowed = canAccessEmployee(
        {
          organizationId: req.auth.organizationId,
          employeeId: actor.employeeId,
          role,
        },
        target
      );

      if (!allowed) {
        deny(res, 403, "You cannot access this employee.");
        return;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
