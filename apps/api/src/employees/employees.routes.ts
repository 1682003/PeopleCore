import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  EmploymentStatus,
  EmploymentType,
  UserRole,
  WorkMode,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import {
  requirePermission,
  requireEmployeeAccess,
} from "../authorization/authorization.middleware";

const router = Router();

function asyncHandler(
  handler: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

const createEmployeeSchema = z.object({
  employeeNumber: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional().nullable(),
  lastName: z.string().trim().min(1).max(100),
  personalEmail: z.string().trim().email().max(254).optional().nullable(),
  workEmail: z.string().trim().email().max(254).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  dateOfBirth: z.coerce.date().optional().nullable(),
  dateOfJoining: z.coerce.date(),
  employmentType: z.nativeEnum(EmploymentType),
  employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
  workMode: z.nativeEnum(WorkMode).optional(),
  managerId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  teamId: z.string().uuid().optional().nullable(),
  jobTitleId: z.string().uuid().optional().nullable(),
  locationId: z.string().uuid().optional().nullable(),
  noticePeriodDays: z.number().int().min(0).max(365).optional(),
});

const updateEmployeeSchema = createEmployeeSchema
  .omit({
    employeeNumber: true,
    employmentType: true,
    dateOfJoining: true,
    noticePeriodDays: true,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

function sendError(
  res: Response,
  status: number,
  message: string
) {
  res.status(status).json({
    success: false,
    message,
  });
}

async function validateReferences(
  organizationId: string,
  data: {
    managerId?: string | null;
    departmentId?: string | null;
    teamId?: string | null;
    jobTitleId?: string | null;
    locationId?: string | null;
  }
): Promise<string | null> {
  if (data.managerId) {
    const manager = await prisma.employee.findFirst({
      where: {
        id: data.managerId,
        organizationId,
        employmentStatus: EmploymentStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (!manager) return "Manager not found or inactive.";
  }

  if (data.departmentId) {
    const department = await prisma.department.findFirst({
      where: {
        id: data.departmentId,
        organizationId,
        isActive: true,
      },
      select: { id: true },
    });

    if (!department) return "Department not found or inactive.";
  }

  if (data.teamId) {
    const team = await prisma.team.findFirst({
      where: {
        id: data.teamId,
        organizationId,
        isActive: true,
      },
      select: {
        id: true,
        departmentId: true,
      },
    });

    if (!team) return "Team not found or inactive.";

    if (
      data.departmentId &&
      team.departmentId !== data.departmentId
    ) {
      return "The selected team does not belong to the selected department.";
    }
  }

  if (data.jobTitleId) {
    const jobTitle = await prisma.jobTitle.findFirst({
      where: {
        id: data.jobTitleId,
        organizationId,
      },
      select: { id: true },
    });

    if (!jobTitle) return "Job title not found.";
  }

  if (data.locationId) {
    const location = await prisma.workLocation.findFirst({
      where: {
        id: data.locationId,
        organizationId,
      },
      select: { id: true },
    });

    if (!location) return "Work location not found.";
  }

  return null;
}

function employeeSelection() {
  return {
    id: true,
    organizationId: true,
    employeeNumber: true,
    firstName: true,
    middleName: true,
    lastName: true,
    workEmail: true,
    phone: true,
    dateOfJoining: true,
    employmentStatus: true,
    workMode: true,
    managerId: true,
    departmentId: true,
    teamId: true,
    jobTitleId: true,
    locationId: true,
    createdAt: true,
    updatedAt: true,
    manager: {
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeNumber: true,
      },
    },
    department: {
      select: {
        id: true,
        name: true,
        code: true,
      },
    },
    team: {
      select: {
        id: true,
        name: true,
      },
    },
    jobTitle: {
      select: {
        id: true,
        title: true,
      },
    },
    location: {
      select: {
        id: true,
        name: true,
      },
    },
  };
}

router.use(requireAuth);
router.use(auditRequest);

// GET /employees
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const role = auth.role as UserRole;

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number(req.query.limit) || 20)
    );

    const search =
      typeof req.query.search === "string"
        ? req.query.search.trim().slice(0, 100)
        : "";

    const status =
      typeof req.query.status === "string"
        ? req.query.status
        : undefined;

    if (
      status &&
      !Object.values(EmploymentStatus).includes(
        status as EmploymentStatus
      )
    ) {
      sendError(res, 400, "Invalid employment status.");
      return;
    }

    let scope: Record<string, unknown>;

    if (
      role === UserRole.HR_OFFICER ||
      role === UserRole.ADMINISTRATOR
    ) {
      scope = {};
    } else if (role === UserRole.MANAGER) {
      const actor = await prisma.user.findFirst({
        where: {
          id: auth.userId,
          organizationId: auth.organizationId,
        },
        select: { employeeId: true },
      });

      if (!actor?.employeeId) {
        sendError(res, 403, "Manager employee profile not found.");
        return;
      }

      scope = {
        OR: [
          { id: actor.employeeId },
          { managerId: actor.employeeId },
        ],
      };
    } else if (role === UserRole.EMPLOYEE) {
      const actor = await prisma.user.findFirst({
        where: {
          id: auth.userId,
          organizationId: auth.organizationId,
        },
        select: { employeeId: true },
      });

      if (!actor?.employeeId) {
        sendError(res, 403, "Employee profile not found.");
        return;
      }

      scope = { id: actor.employeeId };
    } else {
      sendError(res, 403, "Employee directory access denied.");
      return;
    }

    const where = {
      organizationId: auth.organizationId,
      AND: [
        scope,
        ...(search
          ? [{
              OR: [
                { firstName: { contains: search, mode: "insensitive" as const } },
                { lastName: { contains: search, mode: "insensitive" as const } },
                { employeeNumber: { contains: search, mode: "insensitive" as const } },
                { workEmail: { contains: search, mode: "insensitive" as const } },
              ],
            }]
          : []),
      ],
      ...(status
        ? { employmentStatus: status as EmploymentStatus }
        : {}),
    };

    const [employees, total] = await prisma.$transaction([
      prisma.employee.findMany({
        where,
        select: employeeSelection(),
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.employee.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: employees,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

// GET /employees/:employeeId
router.get(
  "/:employeeId",
  requireEmployeeAccess(),
  asyncHandler(async (req, res) => {
    const employee = await prisma.employee.findFirst({
      where: {
        id: req.params.employeeId,
        organizationId: req.auth!.organizationId,
      },
      select: employeeSelection(),
    });

    if (!employee) {
      sendError(res, 404, "Employee not found.");
      return;
    }

    res.status(200).json({
      success: true,
      data: employee,
    });
  })
);

// POST /employees
router.post(
  "/",
  requirePermission("employee:create"),
  asyncHandler(async (req, res) => {
    const parsed = createEmployeeSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid employee information.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const data = parsed.data;
    const organizationId = req.auth!.organizationId;

    if (
      data.dateOfBirth &&
      data.dateOfBirth >= data.dateOfJoining
    ) {
      sendError(res, 400, "Date of birth must precede joining date.");
      return;
    }

    const referenceError = await validateReferences(
      organizationId,
      data
    );

    if (referenceError) {
      sendError(res, 400, referenceError);
      return;
    }

    const employee = await prisma.$transaction(async (tx) => {
      const created = await tx.employee.create({
        data: {
          organizationId,
          employeeNumber: data.employeeNumber,
          firstName: data.firstName,
          middleName: data.middleName,
          lastName: data.lastName,
          personalEmail: data.personalEmail,
          workEmail: data.workEmail,
          phone: data.phone,
          dateOfBirth: data.dateOfBirth,
          dateOfJoining: data.dateOfJoining,
          employmentStatus:
            data.employmentStatus ?? EmploymentStatus.ACTIVE,
          workMode: data.workMode ?? WorkMode.ONSITE,
          managerId: data.managerId,
          departmentId: data.departmentId,
          teamId: data.teamId,
          jobTitleId: data.jobTitleId,
          locationId: data.locationId,
        },
      });

      await tx.employment.create({
        data: {
          organizationId,
          employeeId: created.id,
          employmentType: data.employmentType,
          startDate: data.dateOfJoining,
          noticePeriodDays: data.noticePeriodDays ?? 30,
          endDate:
            data.employmentStatus === EmploymentStatus.TERMINATED
              ? data.dateOfJoining
              : null,
        },
      });

      return created;
    });

    res.status(201).json({
      success: true,
      message: "Employee created successfully.",
      data: employee,
    });
  })
);

// PATCH /employees/:employeeId
router.patch(
  "/:employeeId",
  requirePermission("employee:update"),
  requireEmployeeAccess(),
  asyncHandler(async (req, res) => {
    const parsed = updateEmployeeSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid employee update.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const data = parsed.data;
    const organizationId = req.auth!.organizationId;

    const referenceError = await validateReferences(
      organizationId,
      data
    );

    if (referenceError) {
      sendError(res, 400, referenceError);
      return;
    }

    const updated = await prisma.employee.updateMany({
      where: {
        id: req.params.employeeId,
        organizationId,
      },
      data,
    });

    if (updated.count !== 1) {
      sendError(res, 404, "Employee not found.");
      return;
    }

    const employee = await prisma.employee.findFirst({
      where: {
        id: req.params.employeeId,
        organizationId,
      },
      select: employeeSelection(),
    });

    res.status(200).json({
      success: true,
      message: "Employee updated successfully.",
      data: employee,
    });
  })
);

// PATCH /employees/:employeeId/deactivate
router.patch(
  "/:employeeId/deactivate",
  requirePermission("employee:deactivate"),
  requireEmployeeAccess(),
  asyncHandler(async (req, res) => {
    const employeeId = req.params.employeeId;
    const organizationId = req.auth!.organizationId;
    const endDate = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.findFirst({
        where: {
          id: employeeId,
          organizationId,
        },
        select: {
          id: true,
          employmentStatus: true,
        },
      });

      if (!employee) return "NOT_FOUND";
      if (employee.employmentStatus === EmploymentStatus.TERMINATED) {
        return "ALREADY_TERMINATED";
      }

      await tx.employee.update({
        where: { id: employee.id },
        data: {
          employmentStatus: EmploymentStatus.TERMINATED,
        },
      });

      await tx.employment.updateMany({
        where: {
          employeeId,
          organizationId,
          endDate: null,
        },
        data: { endDate },
      });

      // Immediately disable the employee's account and revoke sessions.
      const user = await tx.user.findFirst({
        where: {
          employeeId,
          organizationId,
        },
        select: { id: true },
      });

      if (user) {
        await tx.user.update({
          where: { id: user.id },
          data: { status: "DEACTIVATED" },
        });

        await tx.authSession.updateMany({
          where: {
            userId: user.id,
            organizationId,
            revokedAt: null,
          },
          data: { revokedAt: endDate },
        });
      }

      return "SUCCESS";
    });

    if (result === "NOT_FOUND") {
      sendError(res, 404, "Employee not found.");
      return;
    }

    if (result === "ALREADY_TERMINATED") {
      sendError(res, 409, "Employee is already terminated.");
      return;
    }

    res.status(200).json({
      success: true,
      message: "Employee deactivated successfully.",
    });
  })
);

export default router;
