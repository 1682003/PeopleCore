import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import { prisma } from "../lib/prisma";
import { hashPassword } from "../auth/auth.service";

async function main() {
  const organizationName = process.env.BOOTSTRAP_ORG_NAME;
  const organizationSlug = process.env.BOOTSTRAP_ORG_SLUG;
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const firstName = process.env.BOOTSTRAP_ADMIN_FIRST_NAME || "System";
  const lastName = process.env.BOOTSTRAP_ADMIN_LAST_NAME || "Administrator";

  if (
    !organizationName ||
    !organizationSlug ||
    !email ||
    !password ||
    password.length < 12
  ) {
    throw new Error(
      "Configure bootstrap organization, email and a password of at least 12 characters in root .env."
    );
  }

  const existingOrganization = await prisma.organization.findUnique({
    where: { slug: organizationSlug },
  });

  const organization = existingOrganization ??
    await prisma.organization.create({
      data: {
        name: organizationName,
        slug: organizationSlug,
        timezone: "Asia/Kolkata",
        currency: "INR",
      },
    });

  const existingUser = await prisma.user.findUnique({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email,
      },
    },
  });

  if (existingUser) {
    throw new Error(
      "Administrator already exists. Bootstrap will not overwrite existing credentials."
    );
  }

  const passwordHash = await hashPassword(password);

  await prisma.user.create({
    data: {
      organizationId: organization.id,
      email,
      passwordHash,
      firstName,
      lastName,
      role: "ADMINISTRATOR",
      status: "ACTIVE",
      emailVerifiedAt: new Date(),
    },
  });

  console.log("Synthetic organization and administrator created.");
  console.log(`Organization slug: ${organization.slug}`);
  console.log(`Administrator email: ${email}`);
  console.log("Password was not displayed.");
}

main()
  .catch((error) => {
    console.error("Bootstrap failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
