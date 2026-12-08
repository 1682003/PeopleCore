import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  EmploymentStatus,
  ShiftAssignmentStatus,
  Prisma,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import { requirePermission } from "../authorization/authorization.middleware";
import { calculateShiftWindow, isValidTimeZone } from "./shift-time";

const router = Router();

function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

function error(res: Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const d = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === value
  );
}

function dbDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

const templateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  description: z.string().trim().max(500).nullable().optional(),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(0).max(1439),
  timeZone: z.string().min(1).max(100).default("Asia/Kolkata"),
  gracePeriodMinutes: z.number().int().min(0).max(240).default(0),
  isActive: z.boolean().optional(),
});

const assignmentSchema = z.object({
  employeeId: z.string().uuid(),
  shiftTemplateId: z.string().uuid(),
  effectiveFrom: z.string().refine(validDate, "Invalid start date"),
  effectiveTo: z.string().nullable().optional().refine(
    value => value == null || validDate(value),
    "Invalid end date"
  ),
  notes: z.string().trim().max(1000).nullable().optional(),
});

router.use(requireAuth);
router.use(auditRequest);

// POST /shifts/templates
router.post(
  "/templates",
  requirePermission("shift:manage"),
  asyncHandler(async (req, res) => {
    const parsed = templateSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid shift template data.");
      return;
    }

    const data = parsed.data;

    if (data.startMinute === data.endMinute) {
      error(res, 400, "Shift start and end times cannot be equal.");
      return;
    }

    if (!isValidTimeZone(data.timeZone)) {
      error(res, 400, "Invalid IANA timezone.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    try {
      const created = await prisma.shiftTemplate.create({
        data: {
          organizationId,
          name: data.name,
          code: data.code.toUpperCase(),
          description: data.description ?? null,
          startMinute: data.startMinute,
          endMinute: data.endMinute,
          timeZone: data.timeZone,
          gracePeriodMinutes: data.gracePeriodMinutes,
          isActive: data.isActive ?? true,
        },
      });

      res.status(201).json({
        success: true,
        message: "Shift template created.",
        data: created,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        error(res, 409, "A shift with this code already exists.");
        return;
      }
      throw e;
    }
  })
);

// GET /shifts/templates
router.get(
  "/templates",
  requirePermission("shift:read:organization"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const activeOnly = req.query.active !== "false";

    const data = await prisma.shiftTemplate.findMany({
      where: {
        organizationId,
        ...(activeOnly ? { isActive: true } : {}),
      },
      include: {
        _count: { select: { assignments: true } },
      },
      orderBy: { name: "asc" },
    });

    res.json({ success: true, data });
  })
);

// GET /shifts/templates/:id
router.get(
  "/templates/:id",
  requirePermission("shift:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.shiftTemplate.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.auth!.organizationId,
      },
      include: {
        _count: { select: { assignments: true } },
      },
    });

    if (!data) {
      error(res, 404, "Shift template not found.");
      return;
    }

    res.json({ success: true, data });
  })
);

// PATCH /shifts/templates/:id
router.patch(
  "/templates/:id",
  requirePermission("shift:manage"),
  asyncHandler(async (req, res) => {
    const parsed = templateSchema.partial().safeParse(req.body);

    if (!parsed.success || Object.keys(req.body ?? {}).length === 0) {
      error(res, 400, "Invalid shift update.");
      return;
    }

    const existing = await prisma.shiftTemplate.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.auth!.organizationId,
      },
    });

    if (!existing) {
      error(res, 404, "Shift template not found.");
      return;
    }

    const data = { ...parsed.data };

    const startMinute = data.startMinute ?? existing.startMinute;
    const endMinute = data.endMinute ?? existing.endMinute;
    const timeZone = data.timeZone ?? existing.timeZone;

    if (startMinute === endMinute) {
      error(res, 400, "Shift start and end times cannot be equal.");
      return;
    }

    if (!isValidTimeZone(timeZone)) {
      error(res, 400, "Invalid IANA timezone.");
      return;
    }

    try {
      const updated = await prisma.shiftTemplate.update({
        where: { id: existing.id },
        data: {
          ...data,
          code: data.code?.toUpperCase(),
        },
      });

      res.json({
        success: true,
        message: "Shift template updated.",
        data: updated,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        error(res, 409, "Shift code already exists.");
        return;
      }
      throw e;
    }
  })
);

// POST /shifts/assignments
router.post(
  "/assignments",
  requirePermission("shift:manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignmentSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid shift assignment data.");
      return;
    }

    const input = parsed.data;

    if (
      input.effectiveTo &&
      input.effectiveTo < input.effectiveFrom
    ) {
      error(res, 400, "Assignment end date cannot be before start date.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const start = dbDate(input.effectiveFrom);
    const end = input.effectiveTo ? dbDate(input.effectiveTo) : null;

    try {
      const assignment = await prisma.$transaction(async tx => {
        const employee = await tx.employee.findFirst({
          where: {
            id: input.employeeId,
            organizationId,
            employmentStatus: EmploymentStatus.ACTIVE,
          },
          select: { id: true },
        });

        if (!employee) {
          throw new Error("EMPLOYEE_NOT_FOUND");
        }

        const template = await tx.shiftTemplate.findFirst({
          where: {
            id: input.shiftTemplateId,
            organizationId,
            isActive: true,
          },
          select: { id: true },
        });

        if (!template) {
          throw new Error("SHIFT_NOT_FOUND");
        }

        const overlap = await tx.shiftAssignment.findFirst({
          where: {
            organizationId,
            employeeId: input.employeeId,
            status: ShiftAssignmentStatus.ACTIVE,
            effectiveFrom: { lte: end ?? new Date("9999-12-31T00:00:00.000Z") },
            OR: [
              { effectiveTo: null },
              { effectiveTo: { gte: start } },
            ],
          },
          select: { id: true },
        });

        if (overlap) {
          throw new Error("SHIFT_ASSIGNMENT_OVERLAP");
        }

        return tx.shiftAssignment.create({
          data: {
            organizationId,
            employeeId: input.employeeId,
            shiftTemplateId: input.shiftTemplateId,
            effectiveFrom: start,
            effectiveTo: end,
            assignedByUserId: req.auth!.userId,
            notes: input.notes ?? null,
          },
          include: {
            employee: {
              select: {
                id: true,
                employeeNumber: true,
                firstName: true,
                lastName: true,
              },
            },
            shiftTemplate: true,
          },
        });
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });

      res.status(201).json({
        success: true,
        message: "Shift assigned successfully.",
        data: assignment,
      });
    } catch (e) {
      if (e instanceof Error) {
        if (e.message === "EMPLOYEE_NOT_FOUND") {
          error(res, 404, "Active employee not found.");
          return;
        }
        if (e.message === "SHIFT_NOT_FOUND") {
          error(res, 404, "Active shift template not found.");
          return;
        }
        if (e.message === "SHIFT_ASSIGNMENT_OVERLAP") {
          error(res, 409, "Employee already has an overlapping active shift.");
          return;
        }
      }

      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") {
        error(res, 409, "Concurrent assignment conflict. Retry the request.");
        return;
      }

      throw e;
    }
  })
);

// GET /shifts/my
router.get(
  "/my",
  requirePermission("shift:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
        status: "ACTIVE",
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "No employee profile is linked to this account.");
      return;
    }

    const data = await prisma.shiftAssignment.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: user.employeeId,
        status: ShiftAssignmentStatus.ACTIVE,
      },
      include: { shiftTemplate: true },
      orderBy: { effectiveFrom: "desc" },
    });

    res.json({ success: true, data });
  })
);

// GET /shifts/assignments
router.get(
  "/assignments",
  requirePermission("shift:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.shiftAssignment.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        ...(typeof req.query.employeeId === "string"
          ? { employeeId: req.query.employeeId }
          : {}),
        ...(req.query.status === "ACTIVE"
          ? { status: ShiftAssignmentStatus.ACTIVE }
          : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        shiftTemplate: true,
      },
      orderBy: { effectiveFrom: "desc" },
      take: 200,
    });

    res.json({ success: true, data });
  })
);

// PATCH /shifts/assignments/:id/end
router.patch(
  "/assignments/:id/end",
  requirePermission("shift:manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({
      effectiveTo: z.string().refine(validDate, "Invalid end date"),
    }).safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "A valid effectiveTo date is required.");
      return;
    }

    const existing = await prisma.shiftAssignment.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.auth!.organizationId,
        status: ShiftAssignmentStatus.ACTIVE,
      },
    });

    if (!existing) {
      error(res, 404, "Active shift assignment not found.");
      return;
    }

    const end = dbDate(parsed.data.effectiveTo);

    if (end < existing.effectiveFrom) {
      error(res, 400, "End date cannot be before assignment start.");
      return;
    }

    const updated = await prisma.shiftAssignment.update({
      where: { id: existing.id },
      data: {
        effectiveTo: end,
        status: ShiftAssignmentStatus.ENDED,
      },
    });

    res.json({
      success: true,
      message: "Shift assignment ended.",
      data: updated,
    });
  })
);

// GET /shifts/preview/:id?date=YYYY-MM-DD
router.get(
  "/preview/:id",
  requirePermission("shift:read:organization"),
  asyncHandler(async (req, res) => {
    const date = req.query.date;

    if (typeof date !== "string" || !validDate(date)) {
      error(res, 400, "A valid date query parameter is required.");
      return;
    }

    const template = await prisma.shiftTemplate.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.auth!.organizationId,
      },
    });

    if (!template) {
      error(res, 404, "Shift template not found.");
      return;
    }

    try {
      const window = calculateShiftWindow({
        date,
        startMinute: template.startMinute,
        endMinute: template.endMinute,
        timeZone: template.timeZone,
      });

      res.json({
        success: true,
        data: {
          shiftTemplateId: template.id,
          localDate: date,
          ...window,
          gracePeriodMinutes: template.gracePeriodMinutes,
          scheduledLatestClockIn: new Date(
            window.startAt.getTime() +
            template.gracePeriodMinutes * 60000
          ),
        },
      });
    } catch (e) {
      if (e instanceof Error) {
        error(res, 400, e.message);
        return;
      }
      throw e;
    }
  })
);

export default router;