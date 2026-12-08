import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  OnboardingStatus,
  OnboardingTaskStatus,
  EmploymentStatus,
} from "@prisma/client";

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

function error(res: Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

const createRecordSchema = z.object({
  startDate: z.coerce.date().optional(),
  targetDate: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

const updateRecordSchema = z.object({
  status: z.nativeEnum(OnboardingStatus).optional(),
  startDate: z.coerce.date().optional().nullable(),
  targetDate: z.coerce.date().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
}).refine((data) => Object.keys(data).length > 0);

const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional().nullable(),
  dueDate: z.coerce.date().optional().nullable(),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  dueDate: z.coerce.date().optional().nullable(),
  status: z.nativeEnum(OnboardingTaskStatus).optional(),
}).refine((data) => Object.keys(data).length > 0);

router.use(requireAuth);
router.use(auditRequest);
router.use(requirePermission("onboarding:manage"));

router.post(
  "/:employeeId",
  asyncHandler(async (req, res) => {
    const parsed = createRecordSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid onboarding information.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const employeeId = req.params.employeeId;

    const employee = await prisma.employee.findFirst({
      where: {
        id: employeeId,
        organizationId,
        employmentStatus: { not: EmploymentStatus.TERMINATED },
      },
      select: { id: true },
    });

    if (!employee) {
      error(res, 404, "Active employee not found.");
      return;
    }

    const data = parsed.data;

    if (
      data.startDate &&
      data.targetDate &&
      data.targetDate < data.startDate
    ) {
      error(res, 400, "Target date cannot precede start date.");
      return;
    }

    const existing = await prisma.onboardingRecord.findFirst({
      where: { employeeId, organizationId },
      select: { id: true },
    });

    if (existing) {
      error(res, 409, "An onboarding record already exists for this employee.");
      return;
    }

    const record = await prisma.onboardingRecord.create({
      data: {
        organizationId,
        employeeId,
        startDate: data.startDate,
        targetDate: data.targetDate,
        notes: data.notes,
        status: OnboardingStatus.NOT_STARTED,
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
        tasks: true,
      },
    });

    res.status(201).json({
      success: true,
      message: "Onboarding record created.",
      data: record,
    });
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const status =
      typeof req.query.status === "string" ? req.query.status : undefined;

    if (
      status &&
      !Object.values(OnboardingStatus).includes(status as OnboardingStatus)
    ) {
      error(res, 400, "Invalid onboarding status.");
      return;
    }

    const where = {
      organizationId,
      ...(status ? { status: status as OnboardingStatus } : {}),
    };

    const [records, total] = await prisma.$transaction([
      prisma.onboardingRecord.findMany({
        where,
        include: {
          employee: {
            select: {
              id: true,
              employeeNumber: true,
              firstName: true,
              lastName: true,
              workEmail: true,
            },
          },
          _count: { select: { tasks: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.onboardingRecord.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: records,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

router.get(
  "/:recordId",
  asyncHandler(async (req, res) => {
    const record = await prisma.onboardingRecord.findFirst({
      where: {
        id: req.params.recordId,
        organizationId: req.auth!.organizationId,
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            employmentStatus: true,
          },
        },
        tasks: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!record) {
      error(res, 404, "Onboarding record not found.");
      return;
    }

    res.status(200).json({ success: true, data: record });
  })
);

router.patch(
  "/:recordId",
  asyncHandler(async (req, res) => {
    const parsed = updateRecordSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid onboarding update.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const existing = await prisma.onboardingRecord.findFirst({
      where: { id: req.params.recordId, organizationId },
    });

    if (!existing) {
      error(res, 404, "Onboarding record not found.");
      return;
    }

    const data = parsed.data;

    const startDate =
      data.startDate === undefined ? existing.startDate : data.startDate;

    const targetDate =
      data.targetDate === undefined ? existing.targetDate : data.targetDate;

    if (startDate && targetDate && targetDate < startDate) {
      error(res, 400, "Target date cannot precede start date.");
      return;
    }

    if (data.status === OnboardingStatus.COMPLETED) {
      const incompleteTasks = await prisma.onboardingTask.count({
        where: {
          onboardingRecordId: existing.id,
          organizationId,
          status: { not: OnboardingTaskStatus.COMPLETED },
        },
      });

      if (incompleteTasks > 0) {
        error(res, 409, "Complete or resolve all onboarding tasks first.");
        return;
      }
    }

    const updated = await prisma.onboardingRecord.update({
      where: { id: existing.id },
      data: {
        ...data,
        completedAt:
          data.status === OnboardingStatus.COMPLETED
            ? new Date()
            : data.status
              ? null
              : undefined,
      },
      include: { tasks: true },
    });

    res.status(200).json({
      success: true,
      message: "Onboarding record updated.",
      data: updated,
    });
  })
);

router.post(
  "/:recordId/tasks",
  asyncHandler(async (req, res) => {
    const parsed = createTaskSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid onboarding task.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const record = await prisma.onboardingRecord.findFirst({
      where: {
        id: req.params.recordId,
        organizationId,
      },
      select: {
        id: true,
        employeeId: true,
        status: true,
      },
    });

    if (!record) {
      error(res, 404, "Onboarding record not found.");
      return;
    }

    if (
      record.status === OnboardingStatus.COMPLETED ||
      record.status === OnboardingStatus.CANCELLED
    ) {
      error(res, 409, "Cannot add tasks to a completed or cancelled record.");
      return;
    }

    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.onboardingTask.create({
        data: {
          organizationId,
          onboardingRecordId: record.id,
          employeeId: record.employeeId,
          title: parsed.data.title,
          description: parsed.data.description,
          dueDate: parsed.data.dueDate,
        },
      });

      await tx.onboardingRecord.update({
        where: { id: record.id },
        data: {
          status: OnboardingStatus.IN_PROGRESS,
          completedAt: null,
        },
      });

      return created;
    });

    res.status(201).json({
      success: true,
      message: "Onboarding task created.",
      data: task,
    });
  })
);

router.patch(
  "/:recordId/tasks/:taskId",
  asyncHandler(async (req, res) => {
    const parsed = updateTaskSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid task update.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const task = await prisma.onboardingTask.findFirst({
      where: {
        id: req.params.taskId,
        onboardingRecordId: req.params.recordId,
        organizationId,
      },
      select: { id: true, onboardingRecordId: true },
    });

    if (!task) {
      error(res, 404, "Onboarding task not found.");
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedTask = await tx.onboardingTask.update({
        where: { id: task.id },
        data: {
          ...parsed.data,
          completedAt:
            parsed.data.status === OnboardingTaskStatus.COMPLETED
              ? new Date()
              : parsed.data.status
                ? null
                : undefined,
        },
      });

      const counts = await tx.onboardingTask.groupBy({
        by: ["status"],
        where: {
          onboardingRecordId: task.onboardingRecordId,
          organizationId,
        },
        _count: { _all: true },
      });

      const total = counts.reduce((sum, item) => sum + item._count._all, 0);
      const completed = counts.find(
        (item) => item.status === OnboardingTaskStatus.COMPLETED
      )?._count._all ?? 0;

      const recordStatus =
        total > 0 && completed === total
          ? OnboardingStatus.COMPLETED
          : OnboardingStatus.IN_PROGRESS;

      await tx.onboardingRecord.update({
        where: { id: task.onboardingRecordId },
        data: {
          status: recordStatus,
          completedAt:
            recordStatus === OnboardingStatus.COMPLETED
              ? new Date()
              : null,
        },
      });

      return updatedTask;
    });

    res.status(200).json({
      success: true,
      message: "Onboarding task updated.",
      data: result,
    });
  })
);

export default router;
