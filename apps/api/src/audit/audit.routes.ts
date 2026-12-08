import { Router, Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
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

router.use(requireAuth);
router.use(requirePermission("audit:read"));

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  actorId: z.string().uuid().optional(),
  action: z.string().max(160).optional(),
  resource: z.string().max(100).optional(),
  statusCode: z.coerce.number().int().min(100).max(599).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional()
});

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listSchema.safeParse(req.query);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid audit query parameters.",
        errors: parsed.error.flatten()
      });
      return;
    }

    const {
      page,
      limit,
      actorId,
      action,
      resource,
      statusCode,
      from,
      to
    } = parsed.data;

    if (from && to && new Date(from) > new Date(to)) {
      res.status(400).json({
        success: false,
        message: "The from date cannot be later than the to date."
      });
      return;
    }

    const auth = req.auth!;

    const where: Prisma.AuditLogWhereInput = {
      organizationId: auth.organizationId
    };

    if (actorId) where.actorId = actorId;
    if (action) {
      where.action = {
        contains: action,
        mode: "insensitive"
      };
    }
    if (resource) {
      where.resource = {
        equals: resource,
        mode: "insensitive"
      };
    }
    if (statusCode) where.statusCode = statusCode;

    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {})
      };
    }

    const skip = (page - 1) * limit;

    const [items, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit
      }),
      prisma.auditLog.count({ where })
    ]);

    res.json({
      success: true,
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const parsed = z.string().uuid().safeParse(req.params.id);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid audit log ID."
      });
      return;
    }

    const record = await prisma.auditLog.findFirst({
      where: {
        id: parsed.data,
        organizationId: req.auth!.organizationId
      }
    });

    if (!record) {
      res.status(404).json({
        success: false,
        message: "Audit record not found."
      });
      return;
    }

    res.json({
      success: true,
      data: record
    });
  })
);

export default router;