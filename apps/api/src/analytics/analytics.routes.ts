import { Router, Request, Response, NextFunction } from "express";
import {
  AttendanceStatus,
  EmploymentStatus,
  LeaveRequestStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import { requirePermission } from "../authorization/authorization.middleware";

const router = Router();

function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

const querySchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function parseDate(value: string): Date | null {
  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

router.use(requireAuth);
router.use(auditRequest);

router.get(
  "/workforce",
  requirePermission("analytics:read"),
  asyncHandler(async (req, res) => {
    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Provide periodStart and periodEnd in YYYY-MM-DD format.",
      });
      return;
    }

    const start = parseDate(parsed.data.periodStart);
    const end = parseDate(parsed.data.periodEnd);

    if (!start || !end || start > end) {
      res.status(400).json({
        success: false,
        message: "Invalid analytics date range.",
      });
      return;
    }

    const days =
      Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;

    if (days > 366) {
      res.status(400).json({
        success: false,
        message: "Analytics date range cannot exceed 366 days.",
      });
      return;
    }

    const organizationId = req.auth!.organizationId;

    const [
      totalEmployees,
      employeeStatuses,
      departmentGroups,
      departments,
      attendanceGroups,
      leaveGroups,
      hiresInPeriod,
      exitRecords,
    ] = await Promise.all([
      prisma.employee.count({
        where: { organizationId },
      }),

      prisma.employee.groupBy({
        by: ["employmentStatus"],
        where: { organizationId },
        _count: { _all: true },
      }),

      prisma.employee.groupBy({
        by: ["departmentId"],
        where: {
          organizationId,
          departmentId: { not: null },
        },
        _count: { _all: true },
      }),

      prisma.department.findMany({
        where: { organizationId },
        select: { id: true, name: true },
      }),

      prisma.attendanceRecord.groupBy({
        by: ["status"],
        where: {
          organizationId,
          workDate: { gte: start, lte: end },
        },
        _count: { _all: true },
      }),

      prisma.leaveRequest.groupBy({
        by: ["status"],
        where: {
          organizationId,
          startDate: { lte: end },
          endDate: { gte: start },
        },
        _count: { _all: true },
      }),

      prisma.employee.count({
        where: {
          organizationId,
          dateOfJoining: { gte: start, lte: end },
        },
      }),

      prisma.employment.findMany({
        where: {
          organizationId,
          endDate: { gte: start, lte: end },
        },
        select: { employeeId: true },
        distinct: ["employeeId"],
      }),
    ]);

    const statusCounts = new Map(
      employeeStatuses.map(item => [
        item.employmentStatus,
        item._count._all,
      ])
    );

    const activeEmployees =
      (statusCounts.get(EmploymentStatus.ACTIVE) ?? 0) +
      (statusCounts.get(EmploymentStatus.ON_LEAVE) ?? 0) +
      (statusCounts.get(EmploymentStatus.NOTICE_PERIOD) ?? 0);

    const inactiveEmployees =
      statusCounts.get(EmploymentStatus.TERMINATED) ?? 0;

    const departmentNames = new Map(
      departments.map(department => [department.id, department.name])
    );

    const departmentCounts = departmentGroups.map(group => ({
      name: group.departmentId
        ? departmentNames.get(group.departmentId) ?? "Unknown Department"
        : "Unassigned",
      count: group._count._all,
    }));

    const assignedCount = departmentGroups.reduce(
      (total, group) => total + group._count._all,
      0
    );

    const unassignedCount = totalEmployees - assignedCount;

    if (unassignedCount > 0) {
      departmentCounts.push({
        name: "Unassigned",
        count: unassignedCount,
      });
    }

    const attendanceByStatus: Record<string, number> = {};

    for (const status of Object.values(AttendanceStatus)) {
      attendanceByStatus[status] = 0;
    }

    let attendanceTotal = 0;

    for (const group of attendanceGroups) {
      attendanceByStatus[group.status] = group._count._all;
      attendanceTotal += group._count._all;
    }

    const leaveByStatus: Record<string, number> = {};

    for (const status of Object.values(LeaveRequestStatus)) {
      leaveByStatus[status] = 0;
    }

    let leaveTotal = 0;

    for (const group of leaveGroups) {
      leaveByStatus[group.status] = group._count._all;
      leaveTotal += group._count._all;
    }

    const serviceUrl = (
      process.env.ANALYTICS_SERVICE_URL || "http://localhost:28002"
    ).replace(/\/+$/, "");

    const token = process.env.ANALYTICS_INTERNAL_TOKEN;

    if (!token || token.length < 32) {
      res.status(503).json({
        success: false,
        message: "Analytics service is not configured.",
      });
      return;
    }

    let serviceResponse: globalThis.Response;

    try {
      serviceResponse = await fetch(`${serviceUrl}/analytics/workforce`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": token,
        },
        body: JSON.stringify({
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          totalEmployees,
          activeEmployees,
          inactiveEmployees,
          departments: departmentCounts,
          attendanceTotal,
          attendanceByStatus,
          leaveTotal,
          leaveByStatus,
          hiresInPeriod,
          exitsInPeriod: exitRecords.length,
        }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      res.status(503).json({
        success: false,
        message: "Analytics calculation service is unavailable or timed out.",
      });
      return;
    }

    if (!serviceResponse.ok) {
      res.status(502).json({
        success: false,
        message: "Analytics calculation service returned an error.",
      });
      return;
    }

    let result: unknown;

    try {
      result = await serviceResponse.json();
    } catch {
      res.status(502).json({
        success: false,
        message: "Analytics calculation service returned invalid data.",
      });
      return;
    }

    res.status(200).json(result);
  })
);

export default router;
