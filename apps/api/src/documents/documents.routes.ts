import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import { z } from "zod";
import {
  EmployeeDocumentCategory,
  EmployeeDocumentStatus,
} from "@prisma/client";
import { randomUUID, createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../auth/auth.middleware";
import { auditRequest } from "../audit/audit.service";
import { requirePermission } from "../authorization/authorization.middleware";

const router = Router();

const storageRoot = path.resolve(
  process.env.PRIVATE_DOCUMENT_STORAGE ||
  path.join(process.cwd(), "../../storage/documents")
);

const allowedTypes: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, callback) => {
      const organizationId = req.auth!.organizationId;
      const directory = path.join(storageRoot, organizationId);

      fs.mkdir(directory, { recursive: true })
        .then(() => callback(null, directory))
        .catch((err) => callback(err, ""));
    },
    filename: (_req, file, callback) => {
      const extension = allowedTypes[file.mimetype];
      callback(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedTypes[file.mimetype]) {
      callback(new Error("Only PDF, JPEG and PNG files are accepted."));
      return;
    }
    callback(null, true);
  },
});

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

function sanitizeOriginalName(value: string): string {
  return path.basename(value).replace(/[\r\n"]/g, "_").slice(0, 255);
}

async function validFileSignature(
  filePath: string,
  mimeType: string
): Promise<boolean> {
  const handle = await fs.open(filePath, "r");

  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, 8, 0);
    const bytes = buffer.subarray(0, bytesRead);

    if (mimeType === "application/pdf") {
      return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
    }

    if (mimeType === "image/jpeg") {
      return bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;
    }

    if (mimeType === "image/png") {
      return bytes.length >= 8 &&
        bytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }

    return false;
  } finally {
    await handle.close();
  }
}

const uploadSchema = z.object({
  category: z.nativeEnum(EmployeeDocumentCategory),
  name: z.string().trim().min(2).max(150),
});

router.use(requireAuth);
router.use(auditRequest);
router.use(requirePermission("documents:manage"));

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const employeeId =
      typeof req.query.employeeId === "string"
        ? req.query.employeeId
        : undefined;

    const documents = await prisma.employeeDocument.findMany({
      where: {
        organizationId,
        ...(employeeId ? { employeeId } : {}),
      },
      select: {
        id: true,
        employeeId: true,
        category: true,
        name: true,
        originalFileName: true,
        mimeType: true,
        sizeBytes: true,
        status: true,
        verificationNote: true,
        verifiedAt: true,
        createdAt: true,
        uploadedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
        verifiedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    res.status(200).json({
      success: true,
      data: documents.map((document) => ({
        ...document,
        sizeBytes: document.sizeBytes.toString(),
      })),
    });
  })
);

router.post(
  "/:employeeId/upload",
  upload.single("document"),
  asyncHandler(async (req, res) => {
    const file = req.file;

    if (!file) {
      error(res, 400, "A document file is required.");
      return;
    }

    let saved = false;

    try {
      const parsed = uploadSchema.safeParse(req.body);

      if (!parsed.success) {
        error(res, 400, "Provide a valid document name and category.");
        return;
      }

      const organizationId = req.auth!.organizationId;
      const employeeId = req.params.employeeId;

      const employee = await prisma.employee.findFirst({
        where: { id: employeeId, organizationId },
        select: { id: true },
      });

      if (!employee) {
        error(res, 404, "Employee not found.");
        return;
      }

      const valid = await validFileSignature(file.path, file.mimetype);

      if (!valid) {
        error(res, 400, "File content does not match its declared file type.");
        return;
      }

      const content = await fs.readFile(file.path);
      const checksum = createHash("sha256").update(content).digest("hex");

      const storageKey = `${organizationId}/${file.filename}`;

      const document = await prisma.employeeDocument.create({
        data: {
          organizationId,
          employeeId,
          uploadedByUserId: req.auth!.userId,
          category: parsed.data.category,
          name: parsed.data.name,
          originalFileName: sanitizeOriginalName(file.originalname),
          storageProvider: "PRIVATE_LOCAL",
          storageKey,
          mimeType: file.mimetype,
          sizeBytes: BigInt(file.size),
          checksumSha256: checksum,
        },
        select: {
          id: true,
          employeeId: true,
          category: true,
          name: true,
          originalFileName: true,
          mimeType: true,
          sizeBytes: true,
          status: true,
          checksumSha256: true,
          createdAt: true,
        },
      });

      saved = true;

      res.status(201).json({
        success: true,
        message: "Document uploaded successfully.",
        data: {
          ...document,
          sizeBytes: document.sizeBytes.toString(),
        },
      });
    } finally {
      if (!saved) {
        await fs.unlink(file.path).catch(() => undefined);
      }
    }
  })
);

router.patch(
  "/:documentId/verify",
  requirePermission("documents:verify"),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum([
        EmployeeDocumentStatus.VERIFIED,
        EmployeeDocumentStatus.REJECTED,
      ]),
      verificationNote: z.string().trim().max(1000).optional().nullable(),
    });

    const parsed = schema.safeParse(req.body);

    if (!parsed.success) {
      error(res, 400, "Choose VERIFIED or REJECTED.");
      return;
    }

    const organizationId = req.auth!.organizationId;

    const existing = await prisma.employeeDocument.findFirst({
      where: {
        id: req.params.documentId,
        organizationId,
      },
      select: { id: true },
    });

    if (!existing) {
      error(res, 404, "Document not found.");
      return;
    }

    const document = await prisma.employeeDocument.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status,
        verificationNote: parsed.data.verificationNote,
        verifiedByUserId: req.auth!.userId,
        verifiedAt: new Date(),
      },
      select: {
        id: true,
        employeeId: true,
        name: true,
        status: true,
        verificationNote: true,
        verifiedAt: true,
      },
    });

    res.status(200).json({
      success: true,
      message: "Document verification updated.",
      data: document,
    });
  })
);

router.get(
  "/:documentId/download",
  asyncHandler(async (req, res) => {
    const document = await prisma.employeeDocument.findFirst({
      where: {
        id: req.params.documentId,
        organizationId: req.auth!.organizationId,
      },
      select: {
        storageKey: true,
        originalFileName: true,
        mimeType: true,
      },
    });

    if (!document) {
      error(res, 404, "Document not found.");
      return;
    }

    const filePath = path.resolve(storageRoot, document.storageKey);
    const allowedRoot = storageRoot + path.sep;

    if (!filePath.startsWith(allowedRoot)) {
      error(res, 400, "Invalid document storage reference.");
      return;
    }

    try {
      await fs.access(filePath);
    } catch {
      error(res, 404, "Stored document file not found.");
      return;
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");

    res.download(filePath, document.originalFileName, {
      headers: {
        "Content-Type": document.mimeType,
      },
    });
  })
);

export default router;
