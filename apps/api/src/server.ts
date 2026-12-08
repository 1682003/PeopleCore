import attendanceRouter from "./attendance/attendance.routes";
import shiftsRouter from "./shifts/shifts.routes";
import leaveRouter from "./leave/leave.routes";
import payrollRouter from "./payroll/payroll.routes";
import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import express from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./lib/prisma";
import authRouter, { authErrorHandler } from "./auth/auth.routes";
import employeesRouter from "./employees/employees.routes";
import organizationRouter from "./organization/organization.routes";
import onboardingRouter from "./onboarding/onboarding.routes";
import documentsRouter from "./documents/documents.routes";
import auditRouter from "./audit/audit.routes";
import analyticsRouter from "./analytics/analytics.routes";

const app = express();

app.use(helmet());

app.use(
  cors({
    origin: [process.env.WEB_ORIGIN || "http://localhost:3201", "http://localhost:3202"],
  })
);

app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    service: "peoplecore-api",
    status: "healthy",
  });
});

app.get("/health/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      success: true,
      service: "peoplecore-api",
      database: "connected",
      status: "ready",
    });
  } catch (error) {
    console.error("Database readiness check failed:", error);

    res.status(503).json({
      success: false,
      service: "peoplecore-api",
      database: "disconnected",
      status: "not_ready",
    });
  }
});

app.use("/auth", authRouter);
app.use("/employees", employeesRouter);
app.use("/onboarding", onboardingRouter);
app.use("/documents", documentsRouter);
app.use("/audit", auditRouter);
app.use("/analytics", analyticsRouter);
app.use("/attendance", attendanceRouter);
app.use("/shifts", shiftsRouter);
app.use("/leave", leaveRouter);
app.use("/payroll", payrollRouter);
app.use("/", organizationRouter);

app.use(authErrorHandler);

app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("Unhandled API error:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
);

const port = Number(process.env.API_PORT || 4202);

if (require.main === module) {
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`PeopleCore API running on port ${port}`);
  });

  let shuttingDown = false;

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`${signal} received. Shutting down PeopleCore API...`);

    server.close(async (error) => {
      try {
        await prisma.$disconnect();
      } catch (disconnectError) {
        console.error("Prisma disconnect failed:", disconnectError);
        process.exitCode = 1;
      }

      if (error) {
        console.error("HTTP server shutdown failed:", error);
        process.exitCode = 1;
      }

      process.exit();
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

export default app;
