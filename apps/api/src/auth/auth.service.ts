import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import {
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
} from "./auth.crypto";

const ACCESS_TOKEN_SECONDS = 15 * 60;
const REFRESH_TOKEN_SECONDS = 7 * 24 * 60 * 60;

function requiredSecret(name: string): string {
  const value = process.env[name];

  if (!value || value.length < 32) {
    throw new Error(`${name} must contain at least 32 characters.`);
  }

  return value;
}

function accessSecret(): string {
  return requiredSecret("JWT_ACCESS_SECRET");
}

function refreshSecret(): string {
  return requiredSecret("JWT_REFRESH_SECRET");
}

function issueAccessToken(user: {
  id: string;
  organizationId: string;
  role: string;
}, sessionId: string): string {
  return jwt.sign(
    {
      organizationId: user.organizationId,
      role: user.role,
      sid: sessionId,
    },
    accessSecret(),
    {
      subject: user.id,
      expiresIn: ACCESS_TOKEN_SECONDS,
      issuer: "peoplecore-api",
      audience: "peoplecore-web",
    }
  );
}

function createRefreshToken() {
  const token = generateRefreshToken();

  return {
    token,
    tokenHash: hashRefreshToken(token, refreshSecret()),
  };
}

function sessionExpiry(): Date {
  return new Date(Date.now() + REFRESH_TOKEN_SECONDS * 1000);
}

function createTokenResponse(
  user: {
    id: string;
    organizationId: string;
    role: string;
  },
  sessionId: string,
  refreshToken: string
) {
  return {
    accessToken: issueAccessToken(user, sessionId),
    refreshToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_SECONDS,
  };
}

export class AuthError extends Error {
  constructor(
    message: string,
    public statusCode = 401
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export async function login(input: {
  organizationSlug: string;
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const organization = await prisma.organization.findUnique({
    where: { slug: input.organizationSlug },
  });

  if (!organization || !organization.isActive) {
    throw new AuthError("Invalid organization or credentials.");
  }

  const email = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email,
      },
    },
  });

  if (
    !user ||
    user.status !== "ACTIVE" ||
    !user.passwordHash
  ) {
    throw new AuthError("Invalid organization or credentials.");
  }

  const validPassword = await verifyPassword(
    input.password,
    user.passwordHash
  );

  if (!validPassword) {
    throw new AuthError("Invalid organization or credentials.");
  }

  const refresh = createRefreshToken();
  const expiresAt = sessionExpiry();

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.authSession.create({
      data: {
        userId: user.id,
        organizationId: organization.id,
        tokenHash: refresh.tokenHash,
        expiresAt,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return created;
  });

  return {
    ...createTokenResponse(user, session.id, refresh.token),
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      organizationId: user.organizationId,
    },
  };
}

export async function refreshSession(
  rawRefreshToken: string,
  metadata: {
    ipAddress?: string;
    userAgent?: string;
  } = {}
) {
  if (!/^[A-Za-z0-9_-]{64}$/.test(rawRefreshToken)) {
    throw new AuthError("Invalid or expired refresh token.");
  }

  const tokenHash = hashRefreshToken(
    rawRefreshToken,
    refreshSecret()
  );

  const replacement = createRefreshToken();
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.authSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            organization: true,
          },
        },
      },
    });

    if (
      !existing ||
      existing.revokedAt ||
      existing.expiresAt <= now ||
      !existing.user ||
      existing.user.status !== "ACTIVE" ||
      !existing.user.organization.isActive
    ) {
      throw new AuthError("Invalid or expired refresh token.");
    }

    // Only one concurrent refresh request can revoke this session.
    const revoked = await tx.authSession.updateMany({
      where: {
        id: existing.id,
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        revokedAt: now,
        lastUsedAt: now,
      },
    });

    if (revoked.count !== 1) {
      throw new AuthError("Invalid or expired refresh token.");
    }

    const nextSession = await tx.authSession.create({
      data: {
        userId: existing.userId,
        organizationId: existing.organizationId,
        tokenHash: replacement.tokenHash,
        expiresAt: sessionExpiry(),
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      },
    });

    await tx.authSession.update({
      where: { id: existing.id },
      data: { replacedById: nextSession.id },
    });

    return {
      user: existing.user,
      session: nextSession,
    };
  });

  return createTokenResponse(
    result.user,
    result.session.id,
    replacement.token
  );
}

export async function revokeSession(
  userId: string,
  organizationId: string,
  sessionId: string
): Promise<void> {
  await prisma.authSession.updateMany({
    where: {
      id: sessionId,
      userId,
      organizationId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}

export async function getCurrentUser(
  userId: string,
  organizationId: string
) {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      organizationId,
      status: "ACTIVE",
      organization: {
        isActive: true,
      },
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      status: true,
      organizationId: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AuthError("Account is unavailable.");
  }

  return user;
}

export { hashPassword };
