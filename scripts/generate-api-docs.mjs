import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const modules = [
  ["Authentication", "auth", "/auth"],
  ["Employees", "employees", "/employees"],
  ["Onboarding", "onboarding", "/onboarding"],
  ["Documents", "documents", "/documents"],
  ["Audit", "audit", "/audit"],
  ["Analytics", "analytics", "/analytics"],
  ["Attendance", "attendance", "/attendance"],
  ["Shifts", "shifts", "/shifts"],
  ["Leave", "leave", "/leave"],
  ["Payroll", "payroll", "/payroll"],
  ["Organization", "organization", ""]
];

const routePattern =
  /\brouter\.(get|post|put|patch|delete)\s*\(\s*(['"])([^'"]+)\2/gi;

const routes = [];

for (const [moduleName, fileName, prefix] of modules) {
  const file = path.join(
    root,
    "apps",
    "api",
    "src",
    fileName,
    `${fileName}.routes.ts`
  );

  if (!fs.existsSync(file)) {
    throw new Error(`Missing route file: ${file}`);
  }

  const source = fs.readFileSync(file, "utf8");

  for (const match of source.matchAll(routePattern)) {
    const method = match[1].toUpperCase();
    const route = match[3];

    const fullPath =
      `${prefix}${route.startsWith("/") ? route : `/${route}`}` || "/";

    routes.push({
      module: moduleName,
      method,
      path: fullPath,
      source: path.relative(root, file).replaceAll("\\", "/")
    });
  }
}

routes.sort((a, b) =>
  a.module.localeCompare(b.module) ||
  a.path.localeCompare(b.path) ||
  a.method.localeCompare(b.method)
);

if (routes.length === 0) {
  throw new Error("No routes detected. Documentation not generated.");
}

const counts = {};

for (const route of routes) {
  counts[route.module] = (counts[route.module] || 0) + 1;
}

const lines = [
  "# PeopleCore API Route Reference",
  "",
  "Generated automatically from Express router declarations.",
  "",
  "> Automatically extracted from Express router declarations.",
  "> This document is a route inventory, not a complete OpenAPI contract.",
  "> Request schemas, response schemas and permission details must be",
  "> verified in the corresponding source files.",
  "",
  "## API Base URL",
  "",
  "`http://localhost:4202`",
  "",
  "## Authentication",
  "",
  "Business endpoints require authentication and applicable permissions.",
  "Authentication and authorization middleware are enforced by the API.",
  "Do not assume every endpoint is accessible to every role.",
  "",
  "## Route Summary",
  "",
  "| Module | Extracted routes |",
  "|---|---:|"
];

for (const [moduleName] of modules) {
  lines.push(`| ${moduleName} | ${counts[moduleName] || 0} |`);
}

lines.push(
  "",
  `**Total extracted route declarations: ${routes.length}**`,
  "",
  "## Endpoint Inventory",
  "",
  "| Module | Method | Full path | Source file |",
  "|---|---|---|---|"
);

for (const route of routes) {
  lines.push(
    `| ${route.module} | \`${route.method}\` | \`${route.path}\` | \`${route.source}\` |`
  );
}

lines.push(
  "",
  "## Important limitations",
  "",
  "- Routes declared through `router.route()` may not appear in this inventory.",
  "- Dynamically constructed route paths may not be extracted.",
  "- This generator does not infer request or response schemas.",
  "- Permission requirements must be checked in middleware and route handlers.",
  "- Verify generated paths against the mounted routers before external use.",
  ""
);

const output = path.join(root, "docs", "API-ROUTES.md");

fs.writeFileSync(output, lines.join("\n"), "utf8");

console.log(`Generated ${routes.length} route declarations.`);
console.log(`Documentation: ${path.relative(root, output)}`);

for (const [moduleName] of modules) {
  console.log(`${moduleName}: ${counts[moduleName] || 0}`);
}