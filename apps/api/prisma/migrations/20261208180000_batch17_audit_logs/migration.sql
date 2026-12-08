CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(160) NOT NULL,
    "resource" VARCHAR(100) NOT NULL,
    "resourceId" VARCHAR(100),
    "method" VARCHAR(10) NOT NULL,
    "path" VARCHAR(500) NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(500),
    "requestId" VARCHAR(100),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuditLog_organizationId_fkey"
      FOREIGN KEY ("organizationId")
      REFERENCES "Organization"("id")
      ON DELETE RESTRICT
      ON UPDATE CASCADE
);

CREATE INDEX "AuditLog_organizationId_createdAt_idx"
ON "AuditLog"("organizationId", "createdAt");

CREATE INDEX "AuditLog_organizationId_actorId_createdAt_idx"
ON "AuditLog"("organizationId", "actorId", "createdAt");

CREATE INDEX "AuditLog_organizationId_action_createdAt_idx"
ON "AuditLog"("organizationId", "action", "createdAt");

CREATE INDEX "AuditLog_organizationId_resource_createdAt_idx"
ON "AuditLog"("organizationId", "resource", "createdAt");

CREATE INDEX "AuditLog_organizationId_statusCode_createdAt_idx"
ON "AuditLog"("organizationId", "statusCode", "createdAt");