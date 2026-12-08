import { Router, Request, Response, NextFunction } from "express";
import { LeaveRequestStatus, Prisma, UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import {
  requirePermission,
  requireEmployeeAccess,
} from "../authorization/authorization.middleware";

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

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

function countWorkingDays(start: Date, end: Date): number {
  let count = 0;
  const current = new Date(start);

  while (current <= end) {
    const day = current.getUTCDay();
    if (day !== 0 && day !== 6) count++;
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return count;
}

function isPrismaConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError &&
    (err.code === "P2002" || err.code === "P2034");
}

const createTypeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  description: z.string().trim().max(500).optional(),
  isPaid: z.boolean().optional().default(true),
  annualEntitlementDays: z.number().int().min(0).max(365).default(0),
  maxConsecutiveDays: z.number().int().min(1).max(365).optional().nullable(),
});

const createBalanceSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  year: z.number().int().min(2000).max(2200),
  entitlementDays: z.number().int().min(0).max(365),
});

const createRequestSchema = z.object({
  leaveTypeId: z.string().uuid(),
  startDate: z.string(),
  endDate: z.string(),
  reason: z.string().trim().min(5).max(1000),
});

router.use(requireAuth);

// Create a leave type (HR/admin).
router.post(
  "/types",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid leave type details.");
      return;
    }

    const data = parsed.data;
    const organizationId = req.auth!.organizationId;

    try {
      const type = await prisma.leaveType.create({
        data: {
          organizationId,
          ...data,
          code: data.code.toUpperCase(),
        },
      });

      res.status(201).json({ success: true, data: type });
    } catch (err) {
      if (isPrismaConflict(err)) {
        error(res, 409, "A leave type with this code already exists.");
        return;
      }
      throw err;
    }
  })
);

// List active leave types.
router.get(
  "/types",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const types = await prisma.leaveType.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        isActive: true,
      },
      orderBy: { name: "asc" },
    });

    res.json({ success: true, data: types });
  })
);

// Initialize an employee's annual leave balance (HR/admin).
router.post(
  "/balances",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    const parsed = createBalanceSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid leave balance details.");
      return;
    }

    const data = parsed.data;
    const organizationId = req.auth!.organizationId;

    const [employee, leaveType] = await Promise.all([
      prisma.employee.findFirst({
        where: {
          id: data.employeeId,
          organizationId,
          employmentStatus: "ACTIVE",
        },
        select: { id: true },
      }),
      prisma.leaveType.findFirst({
        where: {
          id: data.leaveTypeId,
          organizationId,
          isActive: true,
        },
        select: { id: true },
      }),
    ]);

    if (!employee || !leaveType) {
      error(res, 404, "Employee or active leave type not found.");
      return;
    }

    try {
      const balance = await prisma.leaveBalance.create({
        data: {
          organizationId,
          employeeId: data.employeeId,
          leaveTypeId: data.leaveTypeId,
          year: data.year,
          entitlementDays: data.entitlementDays,
        },
      });

      res.status(201).json({ success: true, data: balance });
    } catch (err) {
      if (isPrismaConflict(err)) {
        error(res, 409, "A balance already exists for this employee, leave type and year.");
        return;
      }
      throw err;
    }
  })
);

// Current employee's balances.
router.get(
  "/balances/me",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const balances = await prisma.leaveBalance.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: user.employeeId,
      },
      include: {
        leaveType: {
          select: { name: true, code: true, isPaid: true },
        },
      },
      orderBy: [{ year: "desc" }, { leaveType: { name: "asc" } }],
    });

    res.json({ success: true, data: balances });
  })
);

// A manager/HR can view an accessible employee's balances.
router.get(
  "/balances/:employeeId",
  requirePermission("leave:read:team"),
  requireEmployeeAccess("employeeId"),
  asyncHandler(async (req, res) => {
    const balances = await prisma.leaveBalance.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: req.params.employeeId,
      },
      include: {
        leaveType: {
          select: { name: true, code: true, isPaid: true },
        },
      },
      orderBy: [{ year: "desc" }, { leaveType: { name: "asc" } }],
    });

    res.json({ success: true, data: balances });
  })
);

// Submit a leave request for the authenticated employee.
router.post(
  "/requests",
  requirePermission("leave:request"),
  asyncHandler(async (req, res) => {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid leave request details.");
      return;
    }

    const startDate = parseDate(parsed.data.startDate);
    const endDate = parseDate(parsed.data.endDate);

    if (!startDate || !endDate || endDate < startDate) {
      error(res, 400, "Invalid leave date range.");
      return;
    }

    // This batch supports one calendar year per request.
    if (startDate.getUTCFullYear() !== endDate.getUTCFullYear()) {
      error(res, 400, "A leave request cannot cross calendar years.");
      return;
    }

    const workingDays = countWorkingDays(startDate, endDate);
    if (workingDays <= 0) {
      error(res, 400, "The selected dates contain no working days.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId,
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 403, "Your account is not linked to an employee record.");
      return;
    }

    const employeeId = user.employeeId;
    const year = startDate.getUTCFullYear();

    try {
      const request = await prisma.$transaction(async (tx) => {
        const employee = await tx.employee.findFirst({
          where: {
            id: employeeId,
            organizationId,
            employmentStatus: "ACTIVE",
          },
          select: { id: true },
        });

        const leaveType = await tx.leaveType.findFirst({
          where: {
            id: parsed.data.leaveTypeId,
            organizationId,
            isActive: true,
          },
        });

        if (!employee || !leaveType) {
          throw new Error("EMPLOYEE_OR_LEAVE_TYPE_NOT_FOUND");
        }

        if (
          leaveType.maxConsecutiveDays !== null &&
          leaveType.maxConsecutiveDays !== undefined &&
          workingDays > leaveType.maxConsecutiveDays
        ) {
          throw new Error("MAX_CONSECUTIVE_DAYS_EXCEEDED");
        }

        const balance = await tx.leaveBalance.findUnique({
          where: {
            organizationId_employeeId_leaveTypeId_year: {
              organizationId,
              employeeId,
              leaveTypeId: leaveType.id,
              year,
            },
          },
        });

        if (!balance) throw new Error("LEAVE_BALANCE_NOT_INITIALIZED");

        const available =
          balance.entitlementDays - balance.usedDays - balance.pendingDays;

        if (available < workingDays) {
          throw new Error("INSUFFICIENT_LEAVE_BALANCE");
        }

        const overlap = await tx.leaveRequest.findFirst({
          where: {
            organizationId,
            employeeId,
            status: {
              in: [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED],
            },
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
          select: { id: true },
        });

        if (overlap) throw new Error("OVERLAPPING_LEAVE_REQUEST");

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pendingDays: { increment: workingDays } },
        });

        return tx.leaveRequest.create({
          data: {
            organizationId,
            employeeId,
            leaveTypeId: leaveType.id,
            startDate,
            endDate,
            workingDays,
            reason: parsed.data.reason,
          },
        });
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });

      res.status(201).json({ success: true, data: request });
    } catch (err) {
      if (err instanceof Error) {
        const messages: Record<string, [number, string]> = {
          EMPLOYEE_OR_LEAVE_TYPE_NOT_FOUND: [404, "Employee or active leave type not found."],
          MAX_CONSECUTIVE_DAYS_EXCEEDED: [400, "The request exceeds the leave type's maximum consecutive days."],
          LEAVE_BALANCE_NOT_INITIALIZED: [409, "Your leave balance has not been initialized for this year."],
          INSUFFICIENT_LEAVE_BALANCE: [409, "Insufficient available leave balance."],
          OVERLAPPING_LEAVE_REQUEST: [409, "This request overlaps an existing pending or approved leave."],
        };

        const mapped = messages[err.message];
        if (mapped) {
          error(res, mapped[0], mapped[1]);
          return;
        }
      }

      if (isPrismaConflict(err)) {
        error(res, 409, "A conflicting leave request was detected. Please retry.");
        return;
      }
      throw err;
    }
  })
);

// Current employee's leave requests.
router.get(
  "/requests/me",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const requests = await prisma.leaveRequest.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: user.employeeId,
      },
      include: {
        leaveType: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: requests });
  })
);

// HR sees organization requests; managers see their direct reports.
router.get(
  "/requests",
  requirePermission("leave:read:team"),
  asyncHandler(async (req, res) => {
    const actor = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: { employeeId: true, role: true },
    });

    if (!actor) {
      error(res, 403, "User access could not be verified.");
      return;
    }

    const employeeFilter =
      actor.role === UserRole.HR_OFFICER ||
      actor.role === UserRole.ADMINISTRATOR
        ? {}
        : actor.employeeId
          ? { employee: { managerId: actor.employeeId } }
          : { employeeId: "__no_employee__" };

    const requests = await prisma.leaveRequest.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        ...employeeFilter,
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
            managerId: true,
          },
        },
        leaveType: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: requests });
  })
);

// Cancel a pending request belonging to the authenticated employee.
router.patch(
  "/requests/:requestId/cancel",
  requirePermission("leave:request"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.requestId).success) {
      error(res, 400, "Invalid request ID.");
      return;
    }

    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    try {
      const cancelled = await prisma.$transaction(async (tx) => {
        const request = await tx.leaveRequest.findFirst({
          where: {
            id: req.params.requestId,
            organizationId: req.auth!.organizationId,
            employeeId: user.employeeId!,
          },
        });

        if (!request) throw new Error("REQUEST_NOT_FOUND");
        if (request.status !== LeaveRequestStatus.PENDING) {
          throw new Error("REQUEST_NOT_PENDING");
        }

        const balance = await tx.leaveBalance.findUnique({
          where: {
            organizationId_employeeId_leaveTypeId_year: {
              organizationId: request.organizationId,
              employeeId: request.employeeId,
              leaveTypeId: request.leaveTypeId,
              year: request.startDate.getUTCFullYear(),
            },
          },
        });

        if (!balance || balance.pendingDays < request.workingDays) {
          throw new Error("BALANCE_INCONSISTENCY");
        }

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pendingDays: { decrement: request.workingDays } },
        });

        return tx.leaveRequest.update({
          where: { id: request.id },
          data: { status: LeaveRequestStatus.CANCELLED },
        });
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });

      res.json({ success: true, data: cancelled });
    } catch (err) {
      if (err instanceof Error) {
        const messages: Record<string, [number, string]> = {
          REQUEST_NOT_FOUND: [404, "Leave request not found."],
          REQUEST_NOT_PENDING: [409, "Only pending requests can be cancelled."],
          BALANCE_INCONSISTENCY: [409, "Leave balance requires administrative review."],
        };
        const mapped = messages[err.message];
        if (mapped) {
          error(res, mapped[0], mapped[1]);
          return;
        }
      }
      if (isPrismaConflict(err)) {
        error(res, 409, "A conflicting update was detected. Please retry.");
        return;
      }
      throw err;
    }
  })
);

export default router;