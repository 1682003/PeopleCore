import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  AuthError,
  getCurrentUser,
  login,
  refreshSession,
  revokeSession,
} from "./auth.service";
import { requireAuth } from "./auth.middleware";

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

const loginSchema = z.object({
  organizationSlug: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(64).max(128),
});

router.post(
  "/login",
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid login request.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const result = await login({
      ...parsed.data,
      ipAddress: req.ip,
      userAgent: req.get("user-agent"),
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

router.post(
  "/refresh",
  asyncHandler(async (req, res) => {
    const parsed = refreshSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "A valid refresh token is required.",
      });
      return;
    }

    const result = await refreshSession(
      parsed.data.refreshToken,
      {
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      }
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

router.post(
  "/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;

    await revokeSession(
      auth.userId,
      auth.organizationId,
      auth.sessionId
    );

    res.status(200).json({
      success: true,
      message: "Session revoked successfully.",
    });
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;

    const user = await getCurrentUser(
      auth.userId,
      auth.organizationId
    );

    res.status(200).json({
      success: true,
      data: { user },
    });
  })
);

export function authErrorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
) {
  if (error instanceof AuthError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }

  if (error instanceof z.ZodError) {
    res.status(400).json({
      success: false,
      message: "Invalid request.",
    });
    return;
  }

  next(error);
}

export default router;
