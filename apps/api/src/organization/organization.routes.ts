import { Router, Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import { requirePermission } from "../authorization/authorization.middleware";

const router = Router();

const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),
  description: z.string().trim().max(500).nullable().optional(),
});

const departmentUpdateSchema = departmentSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field must be provided."
);

const teamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
});

const teamUpdateSchema = teamSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field must be provided."
);

function organizationId(req: Request): string {
  if (!req.auth?.organizationId) {
    throw Object.assign(new Error("Authentication required."), { status: 401 });
  }
  return req.auth.organizationId;
}

function sendValidationError(res: Response, error: z.ZodError) {
  return res.status(400).json({
    success: false,
    message: "Validation failed.",
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
}

async function validateDepartment(
  departmentId: string | null | undefined,
  orgId: string
) {
  if (departmentId === undefined || departmentId === null) return true;

  const department = await prisma.department.findFirst({
    where: {
      id: departmentId,
      organizationId: orgId,
      isActive: true,
    },
    select: { id: true },
  });

  return Boolean(department);
}

function handleConflict(error: unknown, res: Response) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    res.status(409).json({
      success: false,
      message: "A record with these unique values already exists.",
    });
    return true;
  }

  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  ) {
    res.status(409).json({
      success: false,
      message: "This record is referenced by other records.",
    });
    return true;
  }

  return false;
}

router.use(requireAuth);
router.use(auditRequest);

// ================= DEPARTMENTS =================

// GET /departments
router.get(
  "/departments",
  requirePermission("department:read"),
  asyncHandler(async (req, res) => {
    const orgId = organizationId(req);
    const search = String(req.query.search ?? "").trim();
    const activeOnly = req.query.activeOnly !== "false";

    const departments = await prisma.department.findMany({
      where: {
        organizationId: orgId,
        ...(activeOnly ? { isActive: true } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { code: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        _count: {
          select: { employees: true, teams: true },
        },
      },
      orderBy: { name: "asc" },
    });

    res.json({
      success: true,
      data: departments,
      count: departments.length,
    });
  })
);

// GET /departments/:departmentId
router.get(
  "/departments/:departmentId",
  requirePermission("department:read"),
  asyncHandler(async (req, res) => {
    const department = await prisma.department.findFirst({
      where: {
        id: req.params.departmentId,
        organizationId: organizationId(req),
      },
      include: {
        teams: {
          orderBy: { name: "asc" },
        },
        _count: {
          select: { employees: true },
        },
      },
    });

    if (!department) {
      res.status(404).json({
        success: false,
        message: "Department not found.",
      });
      return;
    }

    res.json({ success: true, data: department });
  })
);

// POST /departments
router.post(
  "/departments",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const parsed = departmentSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);

    const department = await prisma.department.create({
      data: {
        ...parsed.data,
        organizationId: organizationId(req),
      },
    });

    res.status(201).json({
      success: true,
      message: "Department created successfully.",
      data: department,
    });
  })
);

// PATCH /departments/:departmentId
router.patch(
  "/departments/:departmentId",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const parsed = departmentUpdateSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);

    const orgId = organizationId(req);

    const existing = await prisma.department.findFirst({
      where: { id: req.params.departmentId, organizationId: orgId },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Department not found.",
      });
      return;
    }

    const department = await prisma.department.update({
      where: {
        id_organizationId: {
          id: req.params.departmentId,
          organizationId: orgId,
        },
      },
      data: parsed.data,
    });

    res.json({
      success: true,
      message: "Department updated successfully.",
      data: department,
    });
  })
);

// PATCH /departments/:departmentId/deactivate
router.patch(
  "/departments/:departmentId/deactivate",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const orgId = organizationId(req);

    const department = await prisma.department.findFirst({
      where: {
        id: req.params.departmentId,
        organizationId: orgId,
        isActive: true,
      },
      select: {
        id: true,
        _count: {
          select: { employees: true, teams: true },
        },
      },
    });

    if (!department) {
      res.status(404).json({
        success: false,
        message: "Active department not found.",
      });
      return;
    }

    if (department._count.employees > 0 || department._count.teams > 0) {
      res.status(409).json({
        success: false,
        message: "Department cannot be deactivated while employees or teams are assigned.",
        counts: department._count,
      });
      return;
    }

    await prisma.department.update({
      where: {
        id_organizationId: {
          id: department.id,
          organizationId: orgId,
        },
      },
      data: { isActive: false },
    });

    res.json({
      success: true,
      message: "Department deactivated successfully.",
    });
  })
);

// ================= TEAMS =================

// GET /teams
router.get(
  "/teams",
  requirePermission("department:read"),
  asyncHandler(async (req, res) => {
    const orgId = organizationId(req);
    const search = String(req.query.search ?? "").trim();
    const activeOnly = req.query.activeOnly !== "false";

    const teams = await prisma.team.findMany({
      where: {
        organizationId: orgId,
        ...(activeOnly ? { isActive: true } : {}),
        ...(search
          ? { name: { contains: search, mode: "insensitive" } }
          : {}),
      },
      include: {
        department: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        _count: {
          select: { employees: true },
        },
      },
      orderBy: { name: "asc" },
    });

    res.json({
      success: true,
      data: teams,
      count: teams.length,
    });
  })
);

// GET /teams/:teamId
router.get(
  "/teams/:teamId",
  requirePermission("department:read"),
  asyncHandler(async (req, res) => {
    const team = await prisma.team.findFirst({
      where: {
        id: req.params.teamId,
        organizationId: organizationId(req),
      },
      include: {
        department: true,
        _count: {
          select: { employees: true },
        },
      },
    });

    if (!team) {
      res.status(404).json({
        success: false,
        message: "Team not found.",
      });
      return;
    }

    res.json({ success: true, data: team });
  })
);

// POST /teams
router.post(
  "/teams",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const parsed = teamSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);

    const orgId = organizationId(req);

    const valid = await validateDepartment(parsed.data.departmentId, orgId);
    if (!valid) {
      res.status(400).json({
        success: false,
        message: "Department does not exist, is inactive, or belongs to another organization.",
      });
      return;
    }

    const team = await prisma.team.create({
      data: {
        ...parsed.data,
        organizationId: orgId,
      },
      include: { department: true },
    });

    res.status(201).json({
      success: true,
      message: "Team created successfully.",
      data: team,
    });
  })
);

// PATCH /teams/:teamId
router.patch(
  "/teams/:teamId",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const parsed = teamUpdateSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);

    const orgId = organizationId(req);

    const existing = await prisma.team.findFirst({
      where: {
        id: req.params.teamId,
        organizationId: orgId,
      },
      select: { id: true },
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "Team not found.",
      });
      return;
    }

    if ("departmentId" in parsed.data) {
      const valid = await validateDepartment(parsed.data.departmentId, orgId);
      if (!valid) {
        res.status(400).json({
          success: false,
          message: "Department does not exist, is inactive, or belongs to another organization.",
        });
        return;
      }
    }

    const team = await prisma.team.update({
      where: {
        id_organizationId: {
          id: req.params.teamId,
          organizationId: orgId,
        },
      },
      data: parsed.data,
      include: { department: true },
    });

    res.json({
      success: true,
      message: "Team updated successfully.",
      data: team,
    });
  })
);

// PATCH /teams/:teamId/deactivate
router.patch(
  "/teams/:teamId/deactivate",
  requirePermission("department:manage"),
  asyncHandler(async (req, res) => {
    const orgId = organizationId(req);

    const team = await prisma.team.findFirst({
      where: {
        id: req.params.teamId,
        organizationId: orgId,
        isActive: true,
      },
      select: {
        id: true,
        _count: { select: { employees: true } },
      },
    });

    if (!team) {
      res.status(404).json({
        success: false,
        message: "Active team not found.",
      });
      return;
    }

    if (team._count.employees > 0) {
      res.status(409).json({
        success: false,
        message: "Team cannot be deactivated while employees are assigned.",
        employeeCount: team._count.employees,
      });
      return;
    }

    await prisma.team.update({
      where: {
        id_organizationId: {
          id: team.id,
          organizationId: orgId,
        },
      },
      data: { isActive: false },
    });

    res.json({
      success: true,
      message: "Team deactivated successfully.",
    });
  })
);

export default router;
