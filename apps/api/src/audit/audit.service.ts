import { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";

function safeString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.slice(0, maxLength);
}

export function auditRequest(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const startedAt = Date.now();

  res.once("finish", () => {
    const auth = req.auth;

    if (!auth?.organizationId || !auth.userId) {
      return;
    }

    const method = req.method.toUpperCase().slice(0, 10);
    const fullPath = `${req.baseUrl || ""}${req.path}`.slice(0, 500);

    const resource =
      (req.baseUrl || req.path)
        .split("/")
        .filter(Boolean)[0]
        ?.slice(0, 100) || "unknown";

    const requestIdHeader = req.headers["x-request-id"];

    const requestId = Array.isArray(requestIdHeader)
      ? requestIdHeader[0]
      : requestIdHeader;

    const userAgent = safeString(req.headers["user-agent"], 500);

    const ipAddress = safeString(req.ip, 64);

    const statusCode = res.statusCode;

    const outcome =
      statusCode >= 500
        ? "SERVER_ERROR"
        : statusCode >= 400
          ? "CLIENT_ERROR"
          : "SUCCESS";

    const metadata = {
      durationMs: Date.now() - startedAt,
      outcome,
      queryKeys: Object.keys(req.query).slice(0, 30),
      contentLength: safeString(req.headers["content-length"], 30) || null
    };

    void prisma.auditLog.create({
      data: {
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: `${method}:${resource}`.slice(0, 160),
        resource,
        method,
        path: fullPath,
        statusCode,
        ipAddress,
        userAgent,
        requestId: safeString(requestId, 100),
        metadata
      }
    }).catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : "Unknown audit error";

      console.error("[AUDIT_WRITE_FAILURE]", message);
    });
  });

  next();
}