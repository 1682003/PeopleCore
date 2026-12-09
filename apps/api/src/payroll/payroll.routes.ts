import { Router, Request, Response, NextFunction } from "express";
import PDFDocument from "pdfkit";
import {
  Prisma,
  SalaryAssignmentStatus,
  SalaryCalculationType,
  SalaryComponentCategory,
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

function error(res: Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

function isConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError &&
    (err.code === "P2002" || err.code === "P2034");
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value ? date : null;
}

const configurationSchema = z.object({
  currency: z.string().trim().length(3).transform(v => v.toUpperCase()).optional(),
  payFrequency: z.enum(["WEEKLY", "BIWEEKLY", "SEMIMONTHLY", "MONTHLY"]).optional(),
  payDay: z.number().int().min(1).max(31).optional(),
  financialYearStartMonth: z.number().int().min(1).max(12).optional(),
  providentFundEnabled: z.boolean().optional(),
  providentFundRate: z.number().min(0).max(100).nullable().optional(),
  employerProvidentFundRate: z.number().min(0).max(100).nullable().optional(),
  professionalTaxEnabled: z.boolean().optional(),
  taxDeductionEnabled: z.boolean().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
}).strict();

const componentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  description: z.string().trim().max(500).nullable().optional(),
  category: z.nativeEnum(SalaryComponentCategory),
  calculationType: z.nativeEnum(SalaryCalculationType),
  percentageBase: z.enum(["BASIC", "GROSS"]).nullable().optional(),
  isTaxable: z.boolean().optional().default(true),
  isStatutory: z.boolean().optional().default(false),
});

const componentUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isTaxable: z.boolean().optional(),
  isStatutory: z.boolean().optional(),
  isActive: z.boolean().optional(),
}).strict();

const structureItemSchema = z.object({
  componentId: z.string().uuid(),
  fixedAmount: z.number().positive().max(9999999999).optional(),
  percentage: z.number().positive().max(100).optional(),
});

const structureSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/),
  version: z.number().int().min(1).max(999).optional().default(1),
  description: z.string().trim().max(1000).nullable().optional(),
  currency: z.string().trim().length(3).transform(v => v.toUpperCase()).optional().default("INR"),
  components: z.array(structureItemSchema).max(100).optional().default([]),
});

const assignmentSchema = z.object({
  employeeId: z.string().uuid(),
  salaryStructureId: z.string().uuid(),
  effectiveFrom: z.string(),
  effectiveTo: z.string().optional().nullable(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

router.use(requireAuth);
router.use(auditRequest);

// -----------------------------------------------------------------------------
// PAYROLL CONFIGURATION
// -----------------------------------------------------------------------------

router.get(
  "/configuration",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.payrollConfiguration.findUnique({
      where: { organizationId: req.auth!.organizationId },
    });
    res.json({ success: true, data });
  })
);

router.put(
  "/configuration",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    const parsed = configurationSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid payroll configuration.");
      return;
    }

    const data = parsed.data;

    const organizationId = req.auth!.organizationId;

    const existing = await prisma.payrollConfiguration.findUnique({
      where: { organizationId },
    });

    const effectivePfEnabled =
      data.providentFundEnabled ?? existing?.providentFundEnabled ?? false;

    const effectivePfRate =
      data.providentFundRate !== undefined
        ? data.providentFundRate
        : existing?.providentFundRate?.toNumber() ?? null;

    if (effectivePfEnabled && effectivePfRate === null) {
      error(res, 400, "A valid provident fund rate is required while provident fund is enabled.");
      return;
    }

    const result = await prisma.payrollConfiguration.upsert({
      where: { organizationId },
      create: {
        organizationId,
        ...data,
        providentFundRate: data.providentFundRate == null
          ? null : new Prisma.Decimal(data.providentFundRate),
        employerProvidentFundRate: data.employerProvidentFundRate == null
          ? null : new Prisma.Decimal(data.employerProvidentFundRate),
      },
      update: {
        ...data,
        providentFundRate: data.providentFundRate === undefined
          ? undefined
          : data.providentFundRate === null
            ? null : new Prisma.Decimal(data.providentFundRate),
        employerProvidentFundRate: data.employerProvidentFundRate === undefined
          ? undefined
          : data.employerProvidentFundRate === null
            ? null : new Prisma.Decimal(data.employerProvidentFundRate),
      },
    });

    res.json({ success: true, data: result });
  })
);

// -----------------------------------------------------------------------------
// SALARY COMPONENTS
// -----------------------------------------------------------------------------

router.get(
  "/components",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.salaryComponent.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
    res.json({ success: true, data });
  })
);

router.post(
  "/components",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    const parsed = componentSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid salary component details.");
      return;
    }

    const data = parsed.data;

    if (
      data.calculationType === SalaryCalculationType.PERCENTAGE &&
      !data.percentageBase
    ) {
      error(res, 400, "Percentage components require a percentage base.");
      return;
    }

    if (
      data.calculationType === SalaryCalculationType.FIXED &&
      data.percentageBase
    ) {
      error(res, 400, "Fixed components cannot have a percentage base.");
      return;
    }

    try {
      const created = await prisma.salaryComponent.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...data,
          code: data.code.toUpperCase(),
          percentageBase: data.calculationType === SalaryCalculationType.FIXED
            ? null : data.percentageBase,
        },
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      if (isConflict(err)) {
        error(res, 409, "A salary component with this code already exists.");
        return;
      }
      throw err;
    }
  })
);

router.patch(
  "/components/:componentId",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.componentId).success) {
      error(res, 400, "Invalid component ID.");
      return;
    }

    const parsed = componentUpdateSchema.safeParse(req.body);
    if (!parsed.success || Object.keys(req.body ?? {}).length === 0) {
      error(res, 400, "Invalid component update.");
      return;
    }

    const result = await prisma.salaryComponent.updateMany({
      where: {
        id: req.params.componentId,
        organizationId: req.auth!.organizationId,
      },
      data: parsed.data,
    });

    if (!result.count) {
      error(res, 404, "Salary component not found.");
      return;
    }

    const data = await prisma.salaryComponent.findFirst({
      where: {
        id: req.params.componentId,
        organizationId: req.auth!.organizationId,
      },
    });

    res.json({ success: true, data });
  })
);

// -----------------------------------------------------------------------------
// SALARY STRUCTURES
// -----------------------------------------------------------------------------

async function validateStructureItems(
  tx: Prisma.TransactionClient,
  organizationId: string,
  items: z.infer<typeof structureItemSchema>[]
) {
  const ids = items.map(item => item.componentId);

  if (new Set(ids).size !== ids.length) {
    throw new Error("DUPLICATE_STRUCTURE_COMPONENT");
  }

  if (!ids.length) return;

  const components = await tx.salaryComponent.findMany({
    where: {
      organizationId,
      id: { in: ids },
      isActive: true,
    },
  });

  if (components.length !== ids.length) {
    throw new Error("INVALID_STRUCTURE_COMPONENT");
  }

  const byId = new Map(components.map(component => [component.id, component]));

  for (const item of items) {
    const component = byId.get(item.componentId)!;
    const hasFixed = item.fixedAmount !== undefined;
    const hasPercentage = item.percentage !== undefined;

    if (hasFixed === hasPercentage) {
      throw new Error("INVALID_STRUCTURE_AMOUNT");
    }

    if (
      (hasFixed && (!Number.isFinite(item.fixedAmount!) || item.fixedAmount! <= 0)) ||
      (hasPercentage && (
        !Number.isFinite(item.percentage!) ||
        item.percentage! <= 0 ||
        item.percentage! > 100
      ))
    ) {
      throw new Error("INVALID_STRUCTURE_AMOUNT");
    }

    if (
      component.calculationType === SalaryCalculationType.FIXED &&
      !hasFixed
    ) {
      throw new Error("COMPONENT_CALCULATION_MISMATCH");
    }

    if (
      component.calculationType === SalaryCalculationType.PERCENTAGE &&
      !hasPercentage
    ) {
      throw new Error("COMPONENT_CALCULATION_MISMATCH");
    }
  }
}

function mapStructureError(err: unknown, res: Response): boolean {
  if (err instanceof Error) {
    const messages: Record<string, [number, string]> = {
      DUPLICATE_STRUCTURE_COMPONENT: [400, "A component can only appear once in a salary structure."],
      INVALID_STRUCTURE_COMPONENT: [400, "One or more components are invalid or inactive."],
      INVALID_STRUCTURE_AMOUNT: [400, "Each structure component must have exactly one valid positive amount or percentage (maximum 100)."],
      COMPONENT_CALCULATION_MISMATCH: [400, "The amount type does not match the component calculation type."],
    };

    const mapped = messages[err.message];
    if (mapped) {
      error(res, mapped[0], mapped[1]);
      return true;
    }
  }

  if (isConflict(err)) {
    error(res, 409, "A conflicting payroll record already exists.");
    return true;
  }

  return false;
}

router.get(
  "/structures",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.salaryStructure.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        components: { include: { component: true } },
      },
      orderBy: [{ name: "asc" }, { version: "desc" }],
    });
    res.json({ success: true, data });
  })
);

router.post(
  "/structures",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    const parsed = structureSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid salary structure details.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const data = parsed.data;

    try {
      const created = await prisma.$transaction(async tx => {
        await validateStructureItems(tx, organizationId, data.components);

        const structure = await tx.salaryStructure.create({
          data: {
            organizationId,
            name: data.name,
            code: data.code.toUpperCase(),
            version: data.version,
            description: data.description,
            currency: data.currency,
          },
          select: { id: true },
        });

        if (data.components.length > 0) {
          await tx.salaryStructureComponent.createMany({
            data: data.components.map(item => ({
              organizationId,
              structureId: structure.id,
              componentId: item.componentId,
              fixedAmount: item.fixedAmount === undefined
                ? null : new Prisma.Decimal(item.fixedAmount),
              percentage: item.percentage === undefined
                ? null : new Prisma.Decimal(item.percentage),
            })),
          });
        }

        return tx.salaryStructure.findFirstOrThrow({
          where: {
            id: structure.id,
            organizationId,
          },
          include: {
            components: { include: { component: true } },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      if (mapStructureError(err, res)) return;
      throw err;
    }
  })
);

router.post(
  "/structures/:structureId/components",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.structureId).success) {
      error(res, 400, "Invalid salary structure ID.");
      return;
    }

    const parsed = structureItemSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid salary structure component.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const item = parsed.data;

    try {
      const result = await prisma.$transaction(async tx => {
        const structure = await tx.salaryStructure.findFirst({
          where: {
            id: req.params.structureId,
            organizationId,
            isActive: true,
          },
          select: { id: true },
        });

        if (!structure) throw new Error("STRUCTURE_NOT_FOUND");

        await validateStructureItems(tx, organizationId, [item]);

        return tx.salaryStructureComponent.create({
          data: {
            organizationId,
            structureId: structure.id,
            componentId: item.componentId,
            fixedAmount: item.fixedAmount === undefined
              ? null : new Prisma.Decimal(item.fixedAmount),
            percentage: item.percentage === undefined
              ? null : new Prisma.Decimal(item.percentage),
          },
          include: { component: true },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      if (err instanceof Error && err.message === "STRUCTURE_NOT_FOUND") {
        error(res, 404, "Active salary structure not found.");
        return;
      }
      if (mapStructureError(err, res)) return;
      throw err;
    }
  })
);

router.delete(
  "/structures/:structureId/components/:componentId",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    if (
      !z.string().uuid().safeParse(req.params.structureId).success ||
      !z.string().uuid().safeParse(req.params.componentId).success
    ) {
      error(res, 400, "Invalid structure or component ID.");
      return;
    }

    const result = await prisma.salaryStructureComponent.deleteMany({
      where: {
        structureId: req.params.structureId,
        componentId: req.params.componentId,
        organizationId: req.auth!.organizationId,
      },
    });

    if (!result.count) {
      error(res, 404, "Salary structure component not found.");
      return;
    }

    res.json({ success: true, message: "Salary structure component removed." });
  })
);

// -----------------------------------------------------------------------------
// EMPLOYEE SALARY ASSIGNMENTS
// -----------------------------------------------------------------------------

router.get(
  "/assignments/me",
  requirePermission("payroll:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: { employeeId: true },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const data = await prisma.salaryAssignment.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        employeeId: user.employeeId,
      },
      include: {
        structure: {
          include: {
            components: { include: { component: true } },
          },
        },
      },
      orderBy: { effectiveFrom: "desc" },
    });

    res.json({ success: true, data });
  })
);

router.get(
  "/assignments",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const data = await prisma.salaryAssignment.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        structure: { select: { id: true, name: true, code: true, version: true, currency: true } },
      },
      orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    });

    res.json({ success: true, data });
  })
);

router.post(
  "/assignments",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      error(res, 400, "Invalid salary assignment details.");
      return;
    }

    const input = parsed.data;
    const start = parseDate(input.effectiveFrom);
    const end = input.effectiveTo ? parseDate(input.effectiveTo) : null;

    if (!start || (input.effectiveTo && !end) || (end && end < start)) {
      error(res, 400, "Invalid assignment date range. Use YYYY-MM-DD.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    try {
      const created = await prisma.$transaction(async tx => {
        const employee = await tx.employee.findFirst({
          where: {
            id: input.employeeId,
            organizationId,
            employmentStatus: "ACTIVE",
          },
          select: { id: true },
        });

        const structure = await tx.salaryStructure.findFirst({
          where: {
            id: input.salaryStructureId,
            organizationId,
            isActive: true,
          },
          select: { id: true },
        });

        if (!employee || !structure) {
          throw new Error("EMPLOYEE_OR_STRUCTURE_NOT_FOUND");
        }

        const overlap = await tx.salaryAssignment.findFirst({
          where: {
            organizationId,
            employeeId: input.employeeId,
            status: SalaryAssignmentStatus.ACTIVE,
            effectiveFrom: { lte: end ?? new Date("9999-12-31T00:00:00.000Z") },
            OR: [
              { effectiveTo: null },
              { effectiveTo: { gte: start } },
            ],
          },
          select: { id: true },
        });

        if (overlap) throw new Error("SALARY_ASSIGNMENT_OVERLAP");

        return tx.salaryAssignment.create({
          data: {
            organizationId,
            employeeId: input.employeeId,
            salaryStructureId: input.salaryStructureId,
            effectiveFrom: start,
            effectiveTo: end,
            notes: input.notes,
            assignedByUserId: req.auth!.userId,
          },
          include: {
            structure: {
              include: {
                components: { include: { component: true } },
              },
            },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === "EMPLOYEE_OR_STRUCTURE_NOT_FOUND") {
          error(res, 404, "Active employee or salary structure not found.");
          return;
        }
        if (err.message === "SALARY_ASSIGNMENT_OVERLAP") {
          error(res, 409, "This employee already has an active salary assignment covering those dates. End the existing assignment first.");
          return;
        }
      }

      if (isConflict(err)) {
        error(res, 409, "A conflicting salary assignment was detected. Please retry.");
        return;
      }

      throw err;
    }
  })
);

router.patch(
  "/assignments/:assignmentId/end",
  requirePermission("payroll:manage"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.assignmentId).success) {
      error(res, 400, "Invalid salary assignment ID.");
      return;
    }

    const parsed = z.object({
      effectiveTo: z.string(),
    }).strict().safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "An effectiveTo date is required.");
      return;
    }

    const end = parseDate(parsed.data.effectiveTo);
    if (!end) {
      error(res, 400, "Invalid end date. Use YYYY-MM-DD.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const assignment = await prisma.salaryAssignment.findFirst({
      where: {
        id: req.params.assignmentId,
        organizationId,
        status: SalaryAssignmentStatus.ACTIVE,
      },
      select: { id: true, effectiveFrom: true },
    });

    if (!assignment) {
      error(res, 404, "Active salary assignment not found.");
      return;
    }

    if (end < assignment.effectiveFrom) {
      error(res, 400, "End date cannot be earlier than the assignment start date.");
      return;
    }

    const updated = await prisma.salaryAssignment.updateMany({
      where: {
        id: assignment.id,
        organizationId,
        status: SalaryAssignmentStatus.ACTIVE,
      },
      data: {
        effectiveTo: end,
        status: SalaryAssignmentStatus.ENDED,
      },
    });

    if (!updated.count) {
      error(res, 409, "Salary assignment changed before it could be ended. Refresh and retry.");
      return;
    }

    const data = await prisma.salaryAssignment.findFirst({
      where: { id: assignment.id, organizationId },
      include: { structure: true },
    });

    res.json({ success: true, data });
  })
);


// -----------------------------------------------------------------------------
// BATCH13_PAYROLL_CALCULATION_INTEGRATION
// PYTHON PAYROLL ENGINE INTEGRATION
// -----------------------------------------------------------------------------

const calculationDateSchema = z.object({
  asOf: z.string().optional(),
}).strict();

function isCalculationRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value);
}

async function calculateEmployeePayroll(
  employeeId: string,
  organizationId: string,
  asOf: Date,
  res: Response
): Promise<void> {

  const assignment = await prisma.salaryAssignment.findFirst({
    where: {
      organizationId,
      employeeId,
      status: SalaryAssignmentStatus.ACTIVE,
      effectiveFrom: { lte: asOf },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: asOf } },
      ],
    },
    include: {
      structure: {
        include: {
          components: {
            include: {
              component: true,
            },
          },
        },
      },
    },
    orderBy: {
      effectiveFrom: "desc",
    },
  });

  if (!assignment) {
    error(res, 404, "No active salary assignment exists for this employee on the selected date.");
    return;
  }

  if (!assignment.structure.isActive) {
    error(res, 409, "The assigned salary structure is inactive.");
    return;
  }

  const items = assignment.structure.components;

  if (!items.length) {
    error(res, 409, "The assigned salary structure has no salary components.");
    return;
  }

  const components = [];

  for (const item of items) {
    const component = item.component;

    if (!component.isActive) {
      error(res, 409, "The salary structure contains an inactive component.");
      return;
    }

    if (
      component.calculationType === SalaryCalculationType.FIXED &&
      item.fixedAmount === null
    ) {
      error(res, 409, "A fixed salary component has no configured amount.");
      return;
    }

    if (
      component.calculationType === SalaryCalculationType.PERCENTAGE &&
      (
        item.percentage === null ||
        !component.percentageBase
      )
    ) {
      error(res, 409, "A percentage salary component has incomplete configuration.");
      return;
    }

    components.push({
      code: component.code,
      name: component.name,
      category: component.category,
      calculationType: component.calculationType,
      percentageBase: component.percentageBase,
      ...(item.fixedAmount !== null
        ? { fixedAmount: item.fixedAmount.toString() }
        : {}),
      ...(item.percentage !== null
        ? { percentage: item.percentage.toString() }
        : {}),
    });
  }

  const configuration = await prisma.payrollConfiguration.findUnique({
    where: { organizationId },
    select: { currency: true },
  });

  const serviceUrl = (
    process.env.PAYROLL_SERVICE_URL ||
    "http://localhost:28001"
  ).replace(/\/+$/, "");

  let serviceResponse: globalThis.Response;

  try {
    serviceResponse = await fetch(`${serviceUrl}/calculate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        employeeId,
        currency: assignment.structure.currency ||
          configuration?.currency ||
          "INR",
        components,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    error(res, 503, "Payroll calculation service is unavailable or timed out.");
    return;
  }

  if (!serviceResponse.ok) {
    error(res, 502, "Payroll calculation service rejected the calculation request.");
    return;
  }

  let serviceResult: {
    success?: boolean;
    data?: unknown;
  };

  try {
    serviceResult = await serviceResponse.json() as {
      success?: boolean;
      data?: unknown;
    };
  } catch {
    error(res, 502, "Payroll calculation service returned an invalid response.");
    return;
  }

  const calculation = serviceResult.data;

  if (
    serviceResult.success !== true ||
    !isCalculationRecord(calculation) ||
    !isCalculationRecord(calculation.summary) ||
    !Array.isArray(calculation.earnings) ||
    !Array.isArray(calculation.deductions) ||
    ["basicSalary", "grossEarnings", "totalDeductions", "netPay"]
      .some(key => typeof (calculation.summary as Record<string, unknown>)[key] !== "string")
  ) {
    error(res, 502, "Payroll calculation service returned an invalid response.");
    return;
  }

  res.json({
    success: true,
    data: {
      employeeId,
      assignmentId: assignment.id,
      salaryStructure: {
        id: assignment.structure.id,
        name: assignment.structure.name,
        code: assignment.structure.code,
        version: assignment.structure.version,
        currency: assignment.structure.currency,
      },
      effectiveDate: asOf.toISOString().slice(0, 10),
      calculation,
    },
  });
}

router.post(
  "/calculate/me",
  requirePermission("payroll:read:self"),
  asyncHandler(async (req, res) => {
    const parsed = calculationDateSchema.safeParse(req.body ?? {});

    if (!parsed.success) {
      error(res, 400, "Invalid calculation date.");
      return;
    }

    const asOfValue = parsed.data.asOf ??
      new Date().toISOString().slice(0, 10);

    const asOf = parseDate(asOfValue);

    if (!asOf) {
      error(res, 400, "Invalid calculation date. Use YYYY-MM-DD.");
      return;
    }

    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: {
        employeeId: true,
      },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    await calculateEmployeePayroll(
      user.employeeId,
      req.auth!.organizationId,
      asOf,
      res
    );
  })
);

router.post(
  "/calculate/:employeeId",
  requirePermission("payroll:process"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.employeeId).success) {
      error(res, 400, "Invalid employee ID.");
      return;
    }

    const parsed = calculationDateSchema.safeParse(req.body ?? {});

    if (!parsed.success) {
      error(res, 400, "Invalid calculation date.");
      return;
    }

    const asOfValue = parsed.data.asOf ??
      new Date().toISOString().slice(0, 10);

    const asOf = parseDate(asOfValue);

    if (!asOf) {
      error(res, 400, "Invalid calculation date. Use YYYY-MM-DD.");
      return;
    }

    const employee = await prisma.employee.findFirst({
      where: {
        id: req.params.employeeId,
        organizationId: req.auth!.organizationId,
      },
      select: {
        id: true,
      },
    });

    if (!employee) {
      error(res, 404, "Employee not found in your organization.");
      return;
    }

    await calculateEmployeePayroll(
      employee.id,
      req.auth!.organizationId,
      asOf,
      res
    );
  })
);


// -----------------------------------------------------------------------------
// BATCH15_PERSISTENT_PAYROLL_RUNS
// PERSISTENT PAYROLL PROCESSING AND HISTORICAL SNAPSHOTS
// -----------------------------------------------------------------------------

const payrollRunSchema = z.object({
  periodStart: z.string(),
  periodEnd: z.string(),
  idempotencyKey: z.string().trim().min(8).max(128),
}).strict();

function isValidPayrollAmount(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{1,12}(\.\d{1,2})?$/.test(value) &&
    Number.isFinite(Number(value));
}

async function calculatePayrollSnapshot(
  employeeId: string,
  organizationId: string,
  effectiveDate: Date
) {
  const assignment = await prisma.salaryAssignment.findFirst({
    where: {
      employeeId,
      organizationId,
      status: SalaryAssignmentStatus.ACTIVE,
      effectiveFrom: { lte: effectiveDate },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: effectiveDate } },
      ],
    },
    include: {
      structure: {
        include: {
          components: {
            include: {
              component: true,
            },
          },
        },
      },
    },
    orderBy: {
      effectiveFrom: "desc",
    },
  });

  if (!assignment) {
    throw new Error(
      `No active salary assignment for employee ${employeeId}.`
    );
  }

  if (!assignment.structure.isActive) {
    throw new Error(
      `Inactive salary structure for employee ${employeeId}.`
    );
  }

  if (assignment.structure.components.length === 0) {
    throw new Error(
      `Empty salary structure for employee ${employeeId}.`
    );
  }

  const components = [];

  for (const item of assignment.structure.components) {
    const component = item.component;

    if (!component.isActive) {
      throw new Error(
        `Inactive salary component for employee ${employeeId}.`
      );
    }

    if (
      component.calculationType === SalaryCalculationType.FIXED &&
      item.fixedAmount === null
    ) {
      throw new Error(
        `Missing fixed amount for employee ${employeeId}.`
      );
    }

    if (
      component.calculationType === SalaryCalculationType.PERCENTAGE &&
      (
        item.percentage === null ||
        !component.percentageBase
      )
    ) {
      throw new Error(
        `Invalid percentage configuration for employee ${employeeId}.`
      );
    }

    components.push({
      code: component.code,
      name: component.name,
      category: component.category,
      calculationType: component.calculationType,
      percentageBase: component.percentageBase,
      ...(item.fixedAmount !== null
        ? { fixedAmount: item.fixedAmount.toString() }
        : {}),
      ...(item.percentage !== null
        ? { percentage: item.percentage.toString() }
        : {}),
    });
  }

  const configuration = await prisma.payrollConfiguration.findUnique({
    where: { organizationId },
    select: { currency: true },
  });

  const currency =
    assignment.structure.currency ||
    configuration?.currency ||
    "INR";

  const serviceUrl = (
    process.env.PAYROLL_SERVICE_URL ||
    "http://localhost:28001"
  ).replace(/\/+$/, "");

  let response: globalThis.Response;

  try {
    response = await fetch(`${serviceUrl}/calculate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        employeeId,
        currency,
        components,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error("Payroll calculation service unavailable or timed out.");
  }

  if (!response.ok) {
    throw new Error("Payroll calculation service rejected the request.");
  }

  let result: unknown;

  try {
    result = await response.json();
  } catch {
    throw new Error("Payroll calculation service returned invalid JSON.");
  }

  if (!isCalculationRecord(result) || result.success !== true) {
    throw new Error("Invalid payroll calculation response.");
  }

  const calculation = result.data;

  if (
    !isCalculationRecord(calculation) ||
    !isCalculationRecord(calculation.summary) ||
    !Array.isArray(calculation.earnings) ||
    !Array.isArray(calculation.deductions)
  ) {
    throw new Error("Invalid payroll calculation structure.");
  }

  const summary = calculation.summary;

  const basicSalary = summary.basicSalary;
  const grossEarnings = summary.grossEarnings;
  const totalDeductions = summary.totalDeductions;
  const netPay = summary.netPay;

  if (
    !isValidPayrollAmount(basicSalary) ||
    !isValidPayrollAmount(grossEarnings) ||
    !isValidPayrollAmount(totalDeductions) ||
    !isValidPayrollAmount(netPay)
  ) {
    throw new Error("Payroll calculation contains invalid monetary amounts.");
  }

  return {
    employeeId,
    assignmentId: assignment.id,
    currency,
    basicSalary,
    grossEarnings,
    totalDeductions,
    netPay,
    snapshot: {
      employeeId,
      assignmentId: assignment.id,
      salaryStructure: {
        id: assignment.structure.id,
        name: assignment.structure.name,
        code: assignment.structure.code,
        version: assignment.structure.version,
        currency: assignment.structure.currency,
      },
      effectiveDate: effectiveDate.toISOString().slice(0, 10),
      calculation,
    },
  };
}

// CREATE PAYROLL RUN
router.post(
  "/runs",
  requirePermission("payroll:process"),
  asyncHandler(async (req, res) => {
    const parsed = payrollRunSchema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Invalid payroll run details.");
      return;
    }

    const periodStart = parseDate(parsed.data.periodStart);
    const periodEnd = parseDate(parsed.data.periodEnd);

    if (
      !periodStart ||
      !periodEnd ||
      periodStart > periodEnd
    ) {
      error(res, 400, "Invalid payroll period.");
      return;
    }

    const organizationId = req.auth!.organizationId;
    const userId = req.auth!.userId;
    const idempotencyKey = parsed.data.idempotencyKey;

    const existing = await prisma.payrollRun.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId,
          idempotencyKey,
        },
      },
      include: {
        _count: {
          select: { records: true },
        },
      },
    });

    if (existing) {
      if (
        existing.periodStart.getTime() !== periodStart.getTime() ||
        existing.periodEnd.getTime() !== periodEnd.getTime()
      ) {
        error(res, 409, "Idempotency key was already used for another period.");
        return;
      }

      res.status(existing.status === "PROCESSING" ? 202 : 200).json({
        success: true,
        message: "Existing payroll run returned.",
        data: existing,
      });
      return;
    }

    const duplicatePeriod = await prisma.payrollRun.findUnique({
      where: {
        organizationId_periodStart_periodEnd: {
          organizationId,
          periodStart,
          periodEnd,
        },
      },
      include: {
        _count: {
          select: { records: true },
        },
      },
    });

    let run;

    if (duplicatePeriod) {
      if (
        duplicatePeriod.status !== "FAILED" ||
        duplicatePeriod._count.records !== 0
      ) {
        error(res, 409, "A payroll run already exists for this period.");
        return;
      }

      const retryResult = await prisma.payrollRun.updateMany({
        where: {
          id: duplicatePeriod.id,
          status: "FAILED",
        },
        data: {
          status: "PROCESSING",
          idempotencyKey,
          failureMessage: null,
          processedAt: null,
          employeeCount: 0,
          totalGross: new Prisma.Decimal(0),
          totalDeductions: new Prisma.Decimal(0),
          totalNet: new Prisma.Decimal(0),
        },
      });

      if (retryResult.count !== 1) {
        error(res, 409, "Payroll retry is already in progress.");
        return;
      }

      run = await prisma.payrollRun.findUnique({
        where: { id: duplicatePeriod.id },
      });

      if (!run) {
        throw new Error("Unable to retrieve payroll run for retry.");
      }
    } else {
      try {
        run = await prisma.payrollRun.create({
          data: {
            organizationId,
            createdByUserId: userId,
            periodStart,
            periodEnd,
            idempotencyKey,
            status: "PROCESSING",
          },
        });
      } catch (err) {
        if (isConflict(err)) {
          const repeated = await prisma.payrollRun.findUnique({
            where: {
              organizationId_idempotencyKey: {
                organizationId,
                idempotencyKey,
              },
            },
          });

          if (repeated) {
            res.status(202).json({
              success: true,
              message: "Payroll run is already being processed or was processed.",
              data: repeated,
            });
            return;
          }

          error(res, 409, "A conflicting payroll run already exists.");
          return;
        }

        throw err;
      }
    }

    try {
      const employees = await prisma.employee.findMany({
        where: {
          organizationId,
          employmentStatus: "ACTIVE",
          salaryAssignments: {
            some: {
              organizationId,
              status: SalaryAssignmentStatus.ACTIVE,
              effectiveFrom: { lte: periodEnd },
              OR: [
                { effectiveTo: null },
                { effectiveTo: { gte: periodEnd } },
              ],
            },
          },
        },
        select: {
          id: true,
        },
        orderBy: {
          employeeNumber: "asc",
        },
      });

      if (employees.length === 0) {
        throw new Error("No active employees found for payroll processing.");
      }

      const snapshots: Prisma.PayrollRecordCreateManyInput[] = [];

      let totalGross = new Prisma.Decimal(0);
      let totalDeductions = new Prisma.Decimal(0);
      let totalNet = new Prisma.Decimal(0);
      let runCurrency: string | null = null;

      // Sequential calculation avoids overloading the Python service.
      for (const employee of employees) {
        const calculated = await calculatePayrollSnapshot(
          employee.id,
          organizationId,
          periodEnd
        );

        if (runCurrency === null) {
          runCurrency = calculated.currency;
        } else if (runCurrency !== calculated.currency) {
          throw new Error(
            "Mixed currencies are not supported in a single payroll run."
          );
        }

        totalGross = totalGross.plus(calculated.grossEarnings);
        totalDeductions = totalDeductions.plus(calculated.totalDeductions);
        totalNet = totalNet.plus(calculated.netPay);

        snapshots.push({
          organizationId,
          payrollRunId: run.id,
          employeeId: calculated.employeeId,
          salaryAssignmentId: calculated.assignmentId,
          currency: calculated.currency,
          basicSalary: new Prisma.Decimal(calculated.basicSalary),
          grossEarnings: new Prisma.Decimal(calculated.grossEarnings),
          totalDeductions: new Prisma.Decimal(calculated.totalDeductions),
          netPay: new Prisma.Decimal(calculated.netPay),
          snapshot: calculated.snapshot as Prisma.InputJsonValue,
        });
      }

      // Records and COMPLETED status are committed together.
      const completedRun = await prisma.$transaction(async tx => {
        await tx.payrollRecord.createMany({
          data: snapshots,
        });

        return tx.payrollRun.update({
          where: { id: run.id },
          data: {
            status: "COMPLETED",
            currency: runCurrency ?? "INR",
            employeeCount: snapshots.length,
            totalGross,
            totalDeductions,
            totalNet,
            processedAt: new Date(),
            failureMessage: null,
          },
          include: {
            _count: {
              select: { records: true },
            },
          },
        });
      });

      res.status(201).json({
        success: true,
        message: "Payroll run completed successfully.",
        data: completedRun,
      });
    } catch (err) {
      const failureMessage = (
        err instanceof Error
          ? err.message
          : "Unknown payroll processing failure."
      ).slice(0, 1000);

      await prisma.payrollRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          failureMessage,
          processedAt: new Date(),
          employeeCount: 0,
          totalGross: new Prisma.Decimal(0),
          totalDeductions: new Prisma.Decimal(0),
          totalNet: new Prisma.Decimal(0),
        },
      });

      error(res, 422, `Payroll run failed: ${failureMessage}`);
    }
  })
);

// LIST ORGANIZATION PAYROLL RUNS
router.get(
  "/runs",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const parsedLimit = Number(req.query.limit ?? 25);
    const limit = Number.isInteger(parsedLimit)
      ? Math.min(Math.max(parsedLimit, 1), 100)
      : 25;

    const data = await prisma.payrollRun.findMany({
      where: { organizationId },
      include: {
        _count: {
          select: { records: true },
        },
      },
      orderBy: [
        { createdAt: "desc" },
      ],
      take: limit,
    });

    res.json({
      success: true,
      data,
    });
  })
);

// PAYROLL RUN DETAIL
router.get(
  "/runs/:runId",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.runId).success) {
      error(res, 400, "Invalid payroll run ID.");
      return;
    }

    const data = await prisma.payrollRun.findFirst({
      where: {
        id: req.params.runId,
        organizationId: req.auth!.organizationId,
      },
      include: {
        _count: {
          select: { records: true },
        },
      },
    });

    if (!data) {
      error(res, 404, "Payroll run not found.");
      return;
    }

    res.json({ success: true, data });
  })
);

// PAYROLL RUN RECORDS
router.get(
  "/runs/:runId/records",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    if (!z.string().uuid().safeParse(req.params.runId).success) {
      error(res, 400, "Invalid payroll run ID.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const run = await prisma.payrollRun.findFirst({
      where: {
        id: req.params.runId,
        organizationId,
      },
      select: { id: true },
    });

    if (!run) {
      error(res, 404, "Payroll run not found.");
      return;
    }

    const data = await prisma.payrollRecord.findMany({
      where: {
        payrollRunId: run.id,
        organizationId,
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
      },
      orderBy: {
        employee: {
          employeeNumber: "asc",
        },
      },
    });

    res.json({ success: true, data });
  })
);

// EMPLOYEE PAYROLL HISTORY
router.get(
  "/records/me",
  requirePermission("payroll:read:self"),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId: req.auth!.organizationId,
      },
      select: {
        employeeId: true,
      },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const data = await prisma.payrollRecord.findMany({
      where: {
        employeeId: user.employeeId,
        organizationId: req.auth!.organizationId,
        payrollRun: {
          status: "COMPLETED",
        },
      },
      include: {
        payrollRun: {
          select: {
            id: true,
            periodStart: true,
            periodEnd: true,
            status: true,
            processedAt: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 100,
    });

    res.json({ success: true, data });
  })
);


// BATCH 16: SECURE PAYSLIP GENERATION

type PayslipRecord = {
  id: string;
  currency: string;
  basicSalary: { toString(): string };
  grossEarnings: { toString(): string };
  totalDeductions: { toString(): string };
  netPay: { toString(): string };
  snapshot: Prisma.JsonValue;
  createdAt: Date;
  employee: {
    employeeNumber: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
  };
  payrollRun: {
    periodStart: Date;
    periodEnd: Date;
    processedAt: Date | null;
    status: string;
  };
  organization: {
    name: string;
    legalName: string | null;
  };
};

function jsonObject(value: unknown): Record<string, unknown> | null {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return value as Record<string, unknown>;
  }

  return null;
}

function safeText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return fallback;
}

function moneyText(value: unknown, currency: string): string {
  const raw =
    typeof value === "string" || typeof value === "number"
      ? String(value)
      : "0";

  const numeric = Number(raw);

  if (!Number.isFinite(numeric)) {
    return `${currency} 0.00`;
  }

  return `${currency} ${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric)}`;
}

function dateText(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function buildPayslipPdf(record: PayslipRecord): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: {
        top: 48,
        bottom: 48,
        left: 48,
        right: 48,
      },
      info: {
        Title: `Payslip - ${record.employee.employeeNumber}`,
        Author: record.organization.legalName ?? record.organization.name,
        Subject: "Employee payroll statement",
      },
    });

    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.from(chunk));
    });

    doc.on("error", reject);

    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });

    try {
      const currency = record.currency;
      const employeeName = [
        record.employee.firstName,
        record.employee.middleName,
        record.employee.lastName,
      ]
        .filter(Boolean)
        .join(" ");

      const organizationName =
        record.organization.legalName?.trim() ||
        record.organization.name;

      const snapshot = jsonObject(record.snapshot);
      const calculation = jsonObject(snapshot?.calculation);

      const earnings = Array.isArray(calculation?.earnings)
        ? calculation.earnings
        : [];

      const deductions = Array.isArray(calculation?.deductions)
        ? calculation.deductions
        : [];

      doc
        .font("Helvetica-Bold")
        .fontSize(19)
        .text(organizationName, { align: "center" });

      doc
        .moveDown(0.4)
        .font("Helvetica")
        .fontSize(10)
        .text("EMPLOYEE PAYSLIP", { align: "center" });

      doc.moveDown(1);

      const left = 48;
      const right = 547;

      doc
        .moveTo(left, doc.y)
        .lineTo(right, doc.y)
        .stroke();

      doc.moveDown(1);

      doc.font("Helvetica-Bold").fontSize(11).text("EMPLOYEE DETAILS");
      doc.moveDown(0.5);

      doc.font("Helvetica").fontSize(10);

      doc.text(`Employee Name: ${employeeName}`);
      doc.text(`Employee Number: ${record.employee.employeeNumber}`);
      doc.text(`Employee ID: ${record.employee.employeeNumber}`);

      doc.moveDown(0.5);

      doc.text(
        `Pay Period: ${dateText(record.payrollRun.periodStart)} to ${dateText(record.payrollRun.periodEnd)}`
      );

      doc.text(`Currency: ${currency}`);

      doc.moveDown(1);

      doc
        .moveTo(left, doc.y)
        .lineTo(right, doc.y)
        .stroke();

      doc.moveDown(0.8);

      doc.font("Helvetica-Bold").fontSize(12).text("EARNINGS");
      doc.moveDown(0.4);

      doc.font("Helvetica-Bold").fontSize(9);
      doc.text("Component", left, doc.y, { continued: true });
      doc.text("Amount", { align: "right" });

      doc.moveDown(0.3);
      doc.font("Helvetica").fontSize(10);

      for (const item of earnings) {
        const line = jsonObject(item);
        if (!line) continue;

        const name =
          safeText(line.name) ||
          safeText(line.code) ||
          "Earning";

        const amount = moneyText(line.amount, currency);

        doc.text(name, left, doc.y, { continued: true });
        doc.text(amount, { align: "right" });
      }

      doc.moveDown(0.5);
      doc
        .font("Helvetica-Bold")
        .text("Basic Salary", left, doc.y, { continued: true });

      doc.text(moneyText(record.basicSalary.toString(), currency), {
        align: "right",
      });

      doc.moveDown(0.8);

      doc
        .moveTo(left, doc.y)
        .lineTo(right, doc.y)
        .stroke();

      doc.moveDown(0.8);

      doc.font("Helvetica-Bold").fontSize(12).text("DEDUCTIONS");
      doc.moveDown(0.4);

      doc.font("Helvetica-Bold").fontSize(9);
      doc.text("Component", left, doc.y, { continued: true });
      doc.text("Amount", { align: "right" });

      doc.moveDown(0.3);
      doc.font("Helvetica").fontSize(10);

      for (const item of deductions) {
        const line = jsonObject(item);
        if (!line) continue;

        const name =
          safeText(line.name) ||
          safeText(line.code) ||
          "Deduction";

        const amount = moneyText(line.amount, currency);

        doc.text(name, left, doc.y, { continued: true });
        doc.text(amount, { align: "right" });
      }

      doc.moveDown(0.8);

      doc
        .moveTo(left, doc.y)
        .lineTo(right, doc.y)
        .stroke();

      doc.moveDown(1);

      doc.font("Helvetica-Bold").fontSize(11);

      doc.text("Gross Earnings", left, doc.y, { continued: true });
      doc.text(
        moneyText(record.grossEarnings.toString(), currency),
        { align: "right" }
      );

      doc.moveDown(0.5);

      doc.text("Total Deductions", left, doc.y, { continued: true });
      doc.text(
        moneyText(record.totalDeductions.toString(), currency),
        { align: "right" }
      );

      doc.moveDown(0.8);

      doc
        .moveTo(left, doc.y)
        .lineTo(right, doc.y)
        .lineWidth(1.5)
        .stroke();

      doc.moveDown(0.8);

      doc.fontSize(15);
      doc.text("NET PAY", left, doc.y, { continued: true });
      doc.text(
        moneyText(record.netPay.toString(), currency),
        { align: "right" }
      );

      doc.moveDown(2);

      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#555555")
        .text(
          `Generated on: ${new Date().toISOString().slice(0, 10)}`
        );

      doc.moveDown(0.5);

      doc.text(
        "This is a system-generated payslip based on the recorded payroll calculation."
      );

      doc.text(
        "Please contact your HR or payroll administrator for any discrepancy."
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function deliverPayslip(
  record: PayslipRecord,
  res: Response
): Promise<void> {
  const pdf = await buildPayslipPdf(record);

  const filename =
    `payslip-${record.employee.employeeNumber}-` +
    `${dateText(record.payrollRun.periodStart)}.pdf`;

  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Length": String(pdf.length),
    "Cache-Control": "private, no-store, max-age=0",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });

  res.status(200).send(pdf);
}

// EMPLOYEE SELF-SERVICE PAYSLIP DOWNLOAD
router.get(
  "/records/me/:recordId/payslip.pdf",
  requirePermission("payroll:read:self"),
  asyncHandler(async (req, res) => {
    const parsed = z.string().uuid().safeParse(req.params.recordId);

    if (!parsed.success) {
      error(res, 400, "Invalid payroll record ID.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const user = await prisma.user.findFirst({
      where: {
        id: req.auth!.userId,
        organizationId,
      },
      select: {
        employeeId: true,
      },
    });

    if (!user?.employeeId) {
      error(res, 404, "Your account is not linked to an employee record.");
      return;
    }

    const record = await prisma.payrollRecord.findFirst({
      where: {
        id: parsed.data,
        organizationId,
        employeeId: user.employeeId,
        payrollRun: {
          status: "COMPLETED",
        },
      },
      include: {
        employee: {
          select: {
            employeeNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
          },
        },
        payrollRun: {
          select: {
            periodStart: true,
            periodEnd: true,
            processedAt: true,
            status: true,
          },
        },
        organization: {
          select: {
            name: true,
            legalName: true,
          },
        },
      },
    });

    if (!record) {
      error(res, 404, "Payslip not found.");
      return;
    }

    await deliverPayslip(record, res);
  })
);

// AUTHORIZED ORGANIZATION PAYSLIP DOWNLOAD
router.get(
  "/records/:recordId/payslip.pdf",
  requirePermission("payroll:read:organization"),
  asyncHandler(async (req, res) => {
    const parsed = z.string().uuid().safeParse(req.params.recordId);

    if (!parsed.success) {
      error(res, 400, "Invalid payroll record ID.");
      return;
    }

    const record = await prisma.payrollRecord.findFirst({
      where: {
        id: parsed.data,
        organizationId: req.auth!.organizationId,
        payrollRun: {
          status: "COMPLETED",
        },
      },
      include: {
        employee: {
          select: {
            employeeNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
          },
        },
        payrollRun: {
          select: {
            periodStart: true,
            periodEnd: true,
            processedAt: true,
            status: true,
          },
        },
        organization: {
          select: {
            name: true,
            legalName: true,
          },
        },
      },
    });

    if (!record) {
      error(res, 404, "Payslip not found.");
      return;
    }

    await deliverPayslip(record, res);
  })
);

export default router;
