import { Router, Request, Response, NextFunction } from "express";
import {
  LeaveRequestStatus,
  LeaveBalanceTransactionType,
  Prisma,
  UserRole,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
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
  return date.toISOString().slice(0, 10) === value ? date : null;
}

function isPrismaConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError &&
    (err.code === "P2002" || err.code === "P2034");
}

function mapTransactionError(err: unknown, res: Response): boolean {
  if (err instanceof Error) {
    const messages: Record<string, [number, string]> = {
      EMPLOYEE_OR_LEAVE_TYPE_NOT_FOUND: [404, "Employee or active leave type not found."],
      MAX_CONSECUTIVE_DAYS_EXCEEDED: [400, "The request exceeds the leave type's maximum consecutive days."],
      LEAVE_BALANCE_NOT_INITIALIZED: [409, "Leave balance has not been initialized for this year."],
      INSUFFICIENT_LEAVE_BALANCE: [409, "Insufficient available leave balance."],
      OVERLAPPING_LEAVE_REQUEST: [409, "This request overlaps an existing pending or approved leave."],
      REQUEST_NOT_FOUND: [404, "Leave request not found."],
      REQUEST_NOT_PENDING: [409, "Only pending requests can be decided or cancelled."],
      BALANCE_INCONSISTENCY: [409, "Leave balance requires administrative review."],
      NOT_AUTHORIZED_TO_DECIDE: [403, "You are not authorized to decide this leave request."],
      ACTOR_NOT_FOUND: [403, "Your account could not be verified."],
    };

    const mapped = messages[err.message];
    if (mapped) {
      error(res, mapped[0], mapped[1]);
      return true;
    }
  }

  if (isPrismaConflict(err)) {
    error(res, 409, "A conflicting update was detected. Please retry.");
    return true;
  }

  return false;
}

async function countWorkingDays(
  start: Date,
  end: Date,
  organizationId: string,
  tx: Prisma.TransactionClient
): Promise<number> {
  const holidays = await tx.publicHoliday.findMany({
    where: {
      organizationId,
      isActive: true,
      date: { gte: start, lte: end },
    },
    select: { date: true },
  });

  const holidayDates = new Set(
    holidays.map((holiday) => holiday.date.toISOString().slice(0, 10))
  );

  let count = 0;
  const current = new Date(start);

  while (current <= end) {
    const day = current.getUTCDay();
    const key = current.toISOString().slice(0, 10);

    if (day !== 0 && day !== 6 && !holidayDates.has(key)) count++;
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return count;
}

async function writeLedger(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    employeeId: string;
    leaveTypeId: string;
    balanceId: string;
    leaveRequestId?: string;
    actorUserId?: string;
    type: LeaveBalanceTransactionType;
    entitlementDelta?: number;
    usedDelta?: number;
    pendingDelta?: number;
    note?: string;
  }
) {
  return tx.leaveBalanceTransaction.create({
    data: {
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      balanceId: input.balanceId,
      leaveRequestId: input.leaveRequestId,
      actorUserId: input.actorUserId,
      type: input.type,
      entitlementDelta: input.entitlementDelta ?? 0,
      usedDelta: input.usedDelta ?? 0,
      pendingDelta: input.pendingDelta ?? 0,
      note: input.note,
    },
  });
}

async function getActor(userId: string, organizationId: string) {
  return prisma.user.findFirst({
    where: { id: userId, organizationId },
    select: { id: true, employeeId: true, role: true },
  });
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

const holidaySchema = z.object({
  date: z.string(),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional(),
});

const decisionSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

const rejectionSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
});

router.use(requireAuth);
router.use(auditRequest);

// -----------------------------------------------------------------------------
// LEAVE TYPES
// -----------------------------------------------------------------------------

router.post(
  "/types",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid leave type details.");
      return;
    }

    try {
      const type = await prisma.leaveType.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...parsed.data,
          code: parsed.data.code.toUpperCase(),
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

router.get(
  "/types",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const types = await prisma.leaveType.findMany({
      where: { organizationId: req.auth!.organizationId, isActive: true },
      orderBy: { name: "asc" },
    });
    res.json({ success: true, data: types });
  })
);

// -----------------------------------------------------------------------------
// LEAVE BALANCES AND INITIALIZATION LEDGER
// -----------------------------------------------------------------------------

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

    try {
      const balance = await prisma.$transaction(async (tx) => {
        const employee = await tx.employee.findFirst({
          where: {
            id: data.employeeId,
            organizationId,
            employmentStatus: "ACTIVE",
          },
          select: { id: true },
        });

        const leaveType = await tx.leaveType.findFirst({
          where: { id: data.leaveTypeId, organizationId, isActive: true },
          select: { id: true },
        });

        if (!employee || !leaveType) {
          throw new Error("EMPLOYEE_OR_LEAVE_TYPE_NOT_FOUND");
        }

        const created = await tx.leaveBalance.create({
          data: {
            organizationId,
            employeeId: data.employeeId,
            leaveTypeId: data.leaveTypeId,
            year: data.year,
            entitlementDays: data.entitlementDays,
          },
        });

        await writeLedger(tx, {
          organizationId,
          employeeId: data.employeeId,
          leaveTypeId: data.leaveTypeId,
          balanceId: created.id,
          actorUserId: req.auth!.userId,
          type: LeaveBalanceTransactionType.INITIALIZATION,
          entitlementDelta: data.entitlementDays,
          note: `Initial balance for ${data.year}`,
        });

        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.status(201).json({ success: true, data: balance });
    } catch (err) {
      if (mapTransactionError(err, res)) return;
      throw err;
    }
  })
);

router.get(
  "/balances/me",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, organizationId: req.auth!.organizationId },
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
      include: { leaveType: { select: { name: true, code: true, isPaid: true } } },
      orderBy: [{ year: "desc" }, { leaveType: { name: "asc" } }],
    });

    res.json({ success: true, data: balances });
  })
);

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
      include: { leaveType: { select: { name: true, code: true, isPaid: true } } },
      orderBy: [{ year: "desc" }, { leaveType: { name: "asc" } }],
    });
    res.json({ success: true, data: balances });
  })
);

router.get(
  "/ledger/me",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, organizationId: req.auth!.organizationId },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const transactions = await prisma.leaveBalanceTransaction.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: user.employeeId,
      },
      orderBy: { createdAt: "desc" },
      include: {
        leaveType: { select: { name: true, code: true } },
        leaveRequest: { select: { startDate: true, endDate: true, status: true } },
      },
    });

    res.json({ success: true, data: transactions });
  })
);

router.get(
  "/ledger/:employeeId",
  requirePermission("leave:read:team"),
  requireEmployeeAccess("employeeId"),
  asyncHandler(async (req, res) => {
    const transactions = await prisma.leaveBalanceTransaction.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: req.params.employeeId,
      },
      orderBy: { createdAt: "desc" },
      include: {
        leaveType: { select: { name: true, code: true } },
        leaveRequest: { select: { startDate: true, endDate: true, status: true } },
      },
    });
    res.json({ success: true, data: transactions });
  })
);

// -----------------------------------------------------------------------------
// PUBLIC HOLIDAYS
// -----------------------------------------------------------------------------

router.post(
  "/holidays",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    const parsed = holidaySchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid public holiday details.");
      return;
    }

    const date = parseDate(parsed.data.date);
    if (!date) {
      error(res, 400, "Invalid holiday date. Use YYYY-MM-DD.");
      return;
    }

    try {
      const holiday = await prisma.publicHoliday.create({
        data: {
          organizationId: req.auth!.organizationId,
          date,
          name: parsed.data.name,
          description: parsed.data.description,
        },
      });
      res.status(201).json({ success: true, data: holiday });
    } catch (err) {
      if (isPrismaConflict(err)) {
        error(res, 409, "A holiday already exists on this date.");
        return;
      }
      throw err;
    }
  })
);

router.get(
  "/holidays",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const yearValue = req.query.year;
    let dateFilter: Prisma.DateTimeFilter | undefined;

    if (yearValue !== undefined) {
      const year = Number(yearValue);
      if (!Number.isInteger(year) || year < 2000 || year > 2200) {
        error(res, 400, "Invalid holiday year.");
        return;
      }
      dateFilter = {
        gte: new Date(Date.UTC(year, 0, 1)),
        lt: new Date(Date.UTC(year + 1, 0, 1)),
      };
    }

    const holidays = await prisma.publicHoliday.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        isActive: true,
        ...(dateFilter ? { date: dateFilter } : {}),
      },
      orderBy: { date: "asc" },
    });

    res.json({ success: true, data: holidays });
  })
);

router.patch(
  "/holidays/:holidayId",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.holidayId).success) {
      error(res, 400, "Invalid holiday ID.");
      return;
    }

    const parsed = holidaySchema.partial().extend({
      isActive: z.boolean().optional(),
    }).safeParse(req.body);

    if (!parsed.success || Object.keys(req.body ?? {}).length === 0) {
      error(res, 400, "Invalid holiday update.");
      return;
    }

    const data: Prisma.PublicHolidayUpdateManyMutationInput = {};

    if (parsed.data.name !== undefined) data.name = parsed.data.name;
    if (parsed.data.description !== undefined) data.description = parsed.data.description;
    if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;

    if (parsed.data.date !== undefined) {
      const date = parseDate(parsed.data.date);
      if (!date) {
        error(res, 400, "Invalid holiday date. Use YYYY-MM-DD.");
        return;
      }
      data.date = date;
    }

    try {
      const result = await prisma.publicHoliday.updateMany({
        where: {
          id: req.params.holidayId,
          organizationId: req.auth!.organizationId,
        },
        data,
      });

      if (result.count === 0) {
        error(res, 404, "Public holiday not found.");
        return;
      }

      const holiday = await prisma.publicHoliday.findFirst({
        where: {
          id: req.params.holidayId,
          organizationId: req.auth!.organizationId,
        },
      });

      res.json({ success: true, data: holiday });
    } catch (err) {
      if (isPrismaConflict(err)) {
        error(res, 409, "A holiday already exists on this date.");
        return;
      }
      throw err;
    }
  })
);

// -----------------------------------------------------------------------------
router.patch(
  "/holidays/:holidayId/deactivate",
  requirePermission("leave:manage"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.holidayId).success) {
      error(res, 400, "Invalid holiday ID.");
      return;
    }

    const result = await prisma.publicHoliday.updateMany({
      where: {
        id: req.params.holidayId,
        organizationId: req.auth!.organizationId,
        isActive: true,
      },
      data: { isActive: false },
    });

    if (result.count === 0) {
      error(res, 404, "Active public holiday not found.");
      return;
    }

    res.json({ success: true, message: "Public holiday deactivated." });
  })
);
// LEAVE REQUEST SUBMISSION
// -----------------------------------------------------------------------------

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

    if (startDate.getUTCFullYear() !== endDate.getUTCFullYear()) {
      error(res, 400, "A leave request cannot cross calendar years.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, organizationId },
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
        const workingDays = await countWorkingDays(
          startDate, endDate, organizationId, tx
        );

        if (workingDays <= 0) throw new Error("NO_WORKING_DAYS");

        const employee = await tx.employee.findFirst({
          where: { id: employeeId, organizationId, employmentStatus: "ACTIVE" },
          select: { id: true },
        });

        const leaveType = await tx.leaveType.findFirst({
          where: { id: parsed.data.leaveTypeId, organizationId, isActive: true },
        });

        if (!employee || !leaveType) {
          throw new Error("EMPLOYEE_OR_LEAVE_TYPE_NOT_FOUND");
        }

        if (
          leaveType.maxConsecutiveDays !== null &&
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

        if (
          balance.entitlementDays - balance.usedDays - balance.pendingDays <
          workingDays
        ) {
          throw new Error("INSUFFICIENT_LEAVE_BALANCE");
        }

        const overlap = await tx.leaveRequest.findFirst({
          where: {
            organizationId,
            employeeId,
            status: { in: [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED] },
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

        const created = await tx.leaveRequest.create({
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

        await writeLedger(tx, {
          organizationId,
          employeeId,
          leaveTypeId: leaveType.id,
          balanceId: balance.id,
          leaveRequestId: created.id,
          actorUserId: req.auth!.userId,
          type: LeaveBalanceTransactionType.REQUESTED,
          pendingDelta: workingDays,
          note: "Leave request submitted.",
        });

        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.status(201).json({ success: true, data: request });
    } catch (err) {
      if (err instanceof Error && err.message === "NO_WORKING_DAYS") {
        error(res, 400, "The selected dates contain no working days after excluding weekends and holidays.");
        return;
      }
      if (mapTransactionError(err, res)) return;
      throw err;
    }
  })
);

// -----------------------------------------------------------------------------
// REQUEST LISTING
// -----------------------------------------------------------------------------

router.get(
  "/requests/me",
  requirePermission("leave:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, organizationId: req.auth!.organizationId },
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

router.get(
  "/requests",
  requirePermission("leave:read:team"),
  asyncHandler(async (req, res) => {
    const actor = await getActor(req.auth!.userId, req.auth!.organizationId);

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

// -----------------------------------------------------------------------------
// APPROVAL AND REJECTION
// -----------------------------------------------------------------------------

async function decideRequest(
  req: Request,
  res: Response,
  decision: "APPROVED" | "REJECTED",
  reason: string | undefined
) {
  const organizationId = req.auth!.organizationId;
  const actorUserId = req.auth!.userId;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findFirst({
        where: { id: actorUserId, organizationId },
        select: { id: true, employeeId: true, role: true },
      });

      if (!actor) throw new Error("ACTOR_NOT_FOUND");

      const request = await tx.leaveRequest.findFirst({
        where: {
          id: req.params.requestId,
          organizationId,
        },
      });

      if (!request) throw new Error("REQUEST_NOT_FOUND");
      if (request.status !== LeaveRequestStatus.PENDING) {
        throw new Error("REQUEST_NOT_PENDING");
      }

      const organizationWide =
        actor.role === UserRole.HR_OFFICER ||
        actor.role === UserRole.ADMINISTRATOR;

      if (!organizationWide) {
        if (actor.role !== UserRole.MANAGER || !actor.employeeId) {
          throw new Error("NOT_AUTHORIZED_TO_DECIDE");
        }

        const target = await tx.employee.findFirst({
          where: {
            id: request.employeeId,
            organizationId,
          },
          select: { managerId: true },
        });

        if (!target || target.managerId !== actor.employeeId) {
          throw new Error("NOT_AUTHORIZED_TO_DECIDE");
        }
      }

      const balance = await tx.leaveBalance.findUnique({
        where: {
          organizationId_employeeId_leaveTypeId_year: {
            organizationId,
            employeeId: request.employeeId,
            leaveTypeId: request.leaveTypeId,
            year: request.startDate.getUTCFullYear(),
          },
        },
      });

      if (!balance || balance.pendingDays < request.workingDays) {
        throw new Error("BALANCE_INCONSISTENCY");
      }

      if (decision === "APPROVED") {
        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: {
            pendingDays: { decrement: request.workingDays },
            usedDays: { increment: request.workingDays },
          },
        });
      } else {
        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { pendingDays: { decrement: request.workingDays } },
        });
      }

      const updatedRequest = await tx.leaveRequest.update({
        where: { id: request.id },
        data: {
          status: decision,
          reviewedByUserId: actorUserId,
          reviewedAt: new Date(),
          decisionReason: reason,
        },
      });

      await writeLedger(tx, {
        organizationId,
        employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId,
        balanceId: balance.id,
        leaveRequestId: request.id,
        actorUserId,
        type: decision === "APPROVED"
          ? LeaveBalanceTransactionType.APPROVED
          : LeaveBalanceTransactionType.REJECTED,
        usedDelta: decision === "APPROVED" ? request.workingDays : 0,
        pendingDelta: -request.workingDays,
        note: reason ?? `Leave request ${decision.toLowerCase()}.`,
      });

      return updatedRequest;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    res.json({ success: true, data: updated });
  } catch (err) {
    if (mapTransactionError(err, res)) return;
    throw err;
  }
}

router.patch(
  "/requests/:requestId/approve",
  requirePermission("leave:approve"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.requestId).success) {
      error(res, 400, "Invalid request ID.");
      return;
    }

    const parsed = decisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      error(res, 400, "Invalid approval details.");
      return;
    }

    await decideRequest(req, res, "APPROVED", parsed.data.reason);
  })
);

router.patch(
  "/requests/:requestId/reject",
  requirePermission("leave:approve"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.requestId).success) {
      error(res, 400, "Invalid request ID.");
      return;
    }

    const parsed = rejectionSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "A rejection reason of at least five characters is required.");
      return;
    }

    await decideRequest(req, res, "REJECTED", parsed.data.reason);
  })
);

// -----------------------------------------------------------------------------
// CANCELLATION
// -----------------------------------------------------------------------------

router.patch(
  "/requests/:requestId/cancel",
  requirePermission("leave:request"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.requestId).success) {
      error(res, 400, "Invalid request ID.");
      return;
    }

    const user = await prisma.user.findFirst({
      where: { id: req.auth!.userId, organizationId: req.auth!.organizationId },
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

        const updated = await tx.leaveRequest.update({
          where: { id: request.id },
          data: { status: LeaveRequestStatus.CANCELLED },
        });

        await writeLedger(tx, {
          organizationId: request.organizationId,
          employeeId: request.employeeId,
          leaveTypeId: request.leaveTypeId,
          balanceId: balance.id,
          leaveRequestId: request.id,
          actorUserId: req.auth!.userId,
          type: LeaveBalanceTransactionType.CANCELLED,
          pendingDelta: -request.workingDays,
          note: "Employee cancelled pending leave request.",
        });

        return updated;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.json({ success: true, data: cancelled });
    } catch (err) {
      if (mapTransactionError(err, res)) return;
      throw err;
    }
  })
);

export default router;