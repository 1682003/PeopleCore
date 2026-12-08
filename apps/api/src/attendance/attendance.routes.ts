import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AttendanceStatus, EmploymentStatus } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import { requirePermission } from "../authorization/authorization.middleware";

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

function sendError(res: Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

function getLocalDate(timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(part => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function asDatabaseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

const statusSchema = z.object({
  status: z.nativeEnum(AttendanceStatus),
  notes: z.string().trim().max(1000).optional().nullable(),
});

router.use(requireAuth);
router.use(auditRequest);

// Resolve the employee attached to the authenticated account.
async function getCurrentEmployee(
  userId: string,
  organizationId: string
) {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      organizationId,
      status: "ACTIVE",
    },
    select: {
      employeeId: true,
      organization: {
        select: { timezone: true },
      },
    },
  });

  if (!user?.employeeId) return null;

  const employee = await prisma.employee.findFirst({
    where: {
      id: user.employeeId,
      organizationId,
      employmentStatus: EmploymentStatus.ACTIVE,
    },
    select: { id: true },
  });

  if (!employee) return null;

  return {
    employeeId: employee.id,
    timezone: user.organization.timezone,
  };
}

// GET /attendance/me
router.get(
  "/me",
  requirePermission("attendance:read:self"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const current = await getCurrentEmployee(
      req.auth!.userId,
      organizationId
    );

    if (!current) {
      sendError(res, 404, "No active employee profile is linked to this account.");
      return;
    }

    const records = await prisma.attendanceRecord.findMany({
      where: {
        organizationId,
        employeeId: current.employeeId,
      },
      include: { breaks: true },
      orderBy: { workDate: "desc" },
      take: 90,
    });

    res.json({
      success: true,
      data: records,
    });
  })
);

// POST /attendance/clock-in
router.post(
  "/clock-in",
  requirePermission("attendance:write:self"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const current = await getCurrentEmployee(req.auth!.userId, organizationId);

    if (!current) {
      sendError(res, 404, "Active employee profile not found.");
      return;
    }

    const now = new Date();
    const workDate = getLocalDate(current.timezone);

    try {
      const record = await prisma.$transaction(async tx => {
        const created = await tx.attendanceRecord.create({
          data: {
            organizationId,
            employeeId: current.employeeId,
            workDate: asDatabaseDate(workDate),
            clockInAt: now,
            status: AttendanceStatus.PRESENT,
          },
        });

        await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceId: created.id,
            employeeId: current.employeeId,
            actorUserId: req.auth!.userId,
            eventType: "CLOCK_IN",
            occurredAt: now,
          },
        });

        return created;
      });

      res.status(201).json({
        success: true,
        message: "Clock-in recorded.",
        data: record,
      });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2002"
      ) {
        sendError(res, 409, "Attendance already exists for today.");
        return;
      }
      throw error;
    }
  })
);

// POST /attendance/clock-out
router.post(
  "/clock-out",
  requirePermission("attendance:write:self"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const current = await getCurrentEmployee(req.auth!.userId, organizationId);

    if (!current) {
      sendError(res, 404, "Active employee profile not found.");
      return;
    }

    const workDate = getLocalDate(current.timezone);
    const now = new Date();

    try {
      const result = await prisma.$transaction(async tx => {
        const record = await tx.attendanceRecord.findFirst({
          where: {
            organizationId,
            employeeId: current.employeeId,
            workDate: asDatabaseDate(workDate),
          },
        });

        if (!record?.clockInAt || record.clockOutAt) {
          throw new Error("CLOCK_OUT_NOT_ALLOWED");
        }

        const openBreak = await tx.attendanceBreak.findFirst({
          where: {
            organizationId,
            attendanceId: record.id,
            endedAt: null,
          },
        });

        if (openBreak) {
          throw new Error("OPEN_BREAK_EXISTS");
        }

        const changed = await tx.attendanceRecord.updateMany({
          where: {
            id: record.id,
            organizationId,
            clockOutAt: null,
          },
          data: { clockOutAt: now },
        });

        if (changed.count !== 1) {
          throw new Error("CLOCK_OUT_ALREADY_PROCESSED");
        }

        await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceId: record.id,
            employeeId: current.employeeId,
            actorUserId: req.auth!.userId,
            eventType: "CLOCK_OUT",
            occurredAt: now,
          },
        });

        return tx.attendanceRecord.findFirst({
          where: { id: record.id, organizationId },
          include: { breaks: true },
        });
      });

      res.json({
        success: true,
        message: "Clock-out recorded.",
        data: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "OPEN_BREAK_EXISTS") {
          sendError(res, 409, "End your active break before clocking out.");
          return;
        }
        if (
          error.message === "CLOCK_OUT_NOT_ALLOWED" ||
          error.message === "CLOCK_OUT_ALREADY_PROCESSED"
        ) {
          sendError(res, 409, "Clock-in must be active before clocking out.");
          return;
        }
      }
      throw error;
    }
  })
);

// POST /attendance/breaks/start
router.post(
  "/breaks/start",
  requirePermission("attendance:write:self"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const current = await getCurrentEmployee(req.auth!.userId, organizationId);

    if (!current) {
      sendError(res, 404, "Active employee profile not found.");
      return;
    }

    const workDate = getLocalDate(current.timezone);
    const now = new Date();

    try {
      const result = await prisma.$transaction(async tx => {
        const record = await tx.attendanceRecord.findFirst({
          where: {
            organizationId,
            employeeId: current.employeeId,
            workDate: asDatabaseDate(workDate),
          },
        });

        if (!record?.clockInAt || record.clockOutAt) {
          throw new Error("NO_ACTIVE_ATTENDANCE");
        }

        const existing = await tx.attendanceBreak.findFirst({
          where: {
            organizationId,
            attendanceId: record.id,
            endedAt: null,
          },
        });

        if (existing) {
          throw new Error("BREAK_ALREADY_OPEN");
        }

        const created = await tx.attendanceBreak.create({
          data: {
            organizationId,
            attendanceId: record.id,
            startedAt: now,
          },
        });

        await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceId: record.id,
            employeeId: current.employeeId,
            actorUserId: req.auth!.userId,
            eventType: "BREAK_START",
            occurredAt: now,
            metadata: { breakId: created.id },
          },
        });

        return created;
      });

      res.status(201).json({
        success: true,
        message: "Break started.",
        data: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (
          error.message === "BREAK_ALREADY_OPEN" ||
          (error as Error & { code?: string }).code === "P2002"
        ) {
          sendError(res, 409, "An active break already exists.");
          return;
        }
        if (error.message === "NO_ACTIVE_ATTENDANCE") {
          sendError(res, 409, "A valid active attendance session is required.");
          return;
        }
      }
      throw error;
    }
  })
);

// POST /attendance/breaks/end
router.post(
  "/breaks/end",
  requirePermission("attendance:write:self"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const current = await getCurrentEmployee(req.auth!.userId, organizationId);

    if (!current) {
      sendError(res, 404, "Active employee profile not found.");
      return;
    }

    const workDate = getLocalDate(current.timezone);
    const now = new Date();

    try {
      const result = await prisma.$transaction(async tx => {
        const record = await tx.attendanceRecord.findFirst({
          where: {
            organizationId,
            employeeId: current.employeeId,
            workDate: asDatabaseDate(workDate),
          },
        });

        if (!record || record.clockOutAt) {
          throw new Error("NO_ACTIVE_ATTENDANCE");
        }

        const activeBreak = await tx.attendanceBreak.findFirst({
          where: {
            organizationId,
            attendanceId: record.id,
            endedAt: null,
          },
        });

        if (!activeBreak) {
          throw new Error("NO_ACTIVE_BREAK");
        }

        const durationMinutes = Math.max(
          0,
          Math.floor((now.getTime() - activeBreak.startedAt.getTime()) / 60000)
        );

        const changed = await tx.attendanceBreak.updateMany({
          where: {
            id: activeBreak.id,
            organizationId,
            endedAt: null,
          },
          data: {
            endedAt: now,
            durationMinutes,
          },
        });

        if (changed.count !== 1) {
          throw new Error("BREAK_ALREADY_ENDED");
        }

        await tx.attendanceRecord.update({
          where: { id: record.id },
          data: {
            totalBreakMins: { increment: durationMinutes },
          },
        });

        await tx.attendanceEvent.create({
          data: {
            organizationId,
            attendanceId: record.id,
            employeeId: current.employeeId,
            actorUserId: req.auth!.userId,
            eventType: "BREAK_END",
            occurredAt: now,
            metadata: {
              breakId: activeBreak.id,
              durationMinutes,
            },
          },
        });

        return tx.attendanceBreak.findUnique({
          where: { id: activeBreak.id },
        });
      });

      res.json({
        success: true,
        message: "Break ended.",
        data: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "NO_ACTIVE_BREAK") {
          sendError(res, 409, "No active break exists.");
          return;
        }
        if (
          error.message === "NO_ACTIVE_ATTENDANCE" ||
          error.message === "BREAK_ALREADY_ENDED"
        ) {
          sendError(res, 409, "Active attendance or break session not found.");
          return;
        }
      }
      throw error;
    }
  })
);
// GET /attendance
// HR/admin: organization-wide; manager: direct reports only.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const role = req.auth!.role;
    const organizationId = req.auth!.organizationId;

    const canManage = role === "ADMINISTRATOR" || role === "HR_OFFICER";
    const canReadTeam = role === "MANAGER";

    if (!canManage && !canReadTeam) {
      sendError(res, 403, "You cannot access organization attendance.");
      return;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const employeeScope = canReadTeam
      ? {
          managerId: await prisma.employee.findFirst({
            where: {
              organizationId,
              user: { id: req.auth!.userId },
            },
            select: { id: true },
          }).then(value => value?.id ?? "__NO_MANAGER_EMPLOYEE__"),
        }
      : {};

    const [records, total] = await prisma.$transaction([
      prisma.attendanceRecord.findMany({
        where: {
          organizationId,
          ...(canReadTeam ? { employee: employeeScope } : {}),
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
          breaks: true,
        },
        orderBy: { workDate: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.attendanceRecord.count({
        where: {
          organizationId,
          ...(canReadTeam ? { employee: employeeScope } : {}),
        },
      }),
    ]);

    res.json({
      success: true,
      data: records,
      pagination: { page, limit, total },
    });
  })
);

// GET /attendance/:attendanceId/events
// Employee: own records. Manager: direct reports. HR/admin: organization-wide.
router.get(
  "/:attendanceId/events",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const role = req.auth!.role;

    const record = await prisma.attendanceRecord.findFirst({
      where: {
        id: req.params.attendanceId,
        organizationId,
      },
      select: {
        id: true,
        employeeId: true,
      },
    });

    if (!record) {
      sendError(res, 404, "Attendance record not found.");
      return;
    }

    if (role === "EMPLOYEE") {
      const current = await getCurrentEmployee(req.auth!.userId, organizationId);
      if (!current || current.employeeId !== record.employeeId) {
        sendError(res, 403, "You cannot access this attendance history.");
        return;
      }
    } else if (role === "MANAGER") {
      const manager = await prisma.employee.findFirst({
        where: {
          organizationId,
          user: { id: req.auth!.userId },
        },
        select: { id: true },
      });

      const report = await prisma.employee.findFirst({
        where: {
          id: record.employeeId,
          organizationId,
          managerId: manager?.id ?? "__NO_MANAGER__",
        },
        select: { id: true },
      });

      if (!report) {
        sendError(res, 403, "You cannot access this attendance history.");
        return;
      }
    } else if (role !== "HR_OFFICER" && role !== "ADMINISTRATOR") {
      sendError(res, 403, "You cannot access attendance history.");
      return;
    }

    const events = await prisma.attendanceEvent.findMany({
      where: {
        organizationId,
        attendanceId: record.id,
      },
      orderBy: { occurredAt: "asc" },
    });

    res.json({
      success: true,
      data: events,
    });
  })
);

// PATCH /attendance/:attendanceId/status
// HR/admin can correct an attendance status.
router.patch(
  "/:attendanceId/status",
  requirePermission("attendance:manage"),
  asyncHandler(async (req, res) => {
    const parsed = statusSchema.safeParse(req.body);

    if (!parsed.success) {
      sendError(res, 400, "Invalid attendance status.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const now = new Date();

    const result = await prisma.$transaction(async tx => {
      const existing = await tx.attendanceRecord.findFirst({
        where: {
          id: req.params.attendanceId,
          organizationId,
        },
      });

      if (!existing) return null;

      const updated = await tx.attendanceRecord.update({
        where: { id: existing.id },
        data: {
          status: parsed.data.status,
          notes: parsed.data.notes,
        },
        include: { breaks: true },
      });

      await tx.attendanceEvent.create({
        data: {
          organizationId,
          attendanceId: existing.id,
          employeeId: existing.employeeId,
          actorUserId: req.auth!.userId,
          eventType: "STATUS_CORRECTION",
          occurredAt: now,
          metadata: {
            previousStatus: existing.status,
            newStatus: parsed.data.status,
            notes: parsed.data.notes ?? null,
          },
        },
      });

      return updated;
    });

    if (!result) {
      sendError(res, 404, "Attendance record not found.");
      return;
    }

    res.json({
      success: true,
      message: "Attendance status updated.",
      data: result,
    });
  })
);

export default router;
