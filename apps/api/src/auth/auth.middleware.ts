import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { prisma } from "../lib/prisma";

interface AccessClaims extends JwtPayload {
  organizationId: string;
  role: string;
  sid: string;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const header = req.headers.authorization;

    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const token = header.slice(7);

    const secret = process.env.JWT_ACCESS_SECRET;

    if (!secret || secret.length < 32) {
      throw new Error("JWT_ACCESS_SECRET is not configured.");
    }

    const decoded = jwt.verify(token, secret, {
      issuer: "peoplecore-api",
      audience: "peoplecore-web",
    }) as AccessClaims;

    if (
      typeof decoded.sub !== "string" ||
      typeof decoded.organizationId !== "string" ||
      typeof decoded.role !== "string" ||
      typeof decoded.sid !== "string"
    ) {
      res.status(401).json({
        success: false,
        message: "Invalid access token.",
      });
      return;
    }

    // Check the database so logout and account suspension
    // invalidate previously issued access tokens immediately.
    const session = await prisma.authSession.findUnique({
      where: { id: decoded.sid },
      include: {
        user: {
          include: {
            organization: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== decoded.sub ||
      session.organizationId !== decoded.organizationId ||
      session.user.organizationId !== decoded.organizationId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== "ACTIVE" ||
      !session.user.organization.isActive ||
      session.user.role !== decoded.role
    ) {
      res.status(401).json({
        success: false,
        message: "Session is invalid or expired.",
      });
      return;
    }

    req.auth = {
      userId: decoded.sub,
      organizationId: decoded.organizationId,
      sessionId: decoded.sid,
      role: decoded.role,
    };

    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError ||
        error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        message: "Invalid or expired access token.",
      });
      return;
    }

    next(error);
  }
}
