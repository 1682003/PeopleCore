# PeopleCore HRMS

PeopleCore is a Docker-based Human Resource Management System (HRMS) project that brings core employee and workforce operations into one application. It includes a Next.js web interface, a Node.js/TypeScript API, PostgreSQL persistence through Prisma, Redis, and supporting Python services for payroll and workforce analytics.

> **Project status:** This repository contains the implementation described below. Individual workflows and deployment behavior should be verified in the target environment before describing the system as production-ready. Demo data and credentials are environment-specific and are intentionally not published here.

## Key capabilities

- **Authentication and organization context** — organization-scoped access to the application.
- **Employee management** — employee records and related HR operations.
- **Attendance** — attendance records and clock-in/clock-out workflows.
- **Leave management** — leave requests and related approval workflows.
- **Payroll** — payroll configuration, salary components/structures, assignments, payroll runs, and payslip PDF endpoints.
- **Organization management** — department and team endpoints.
- **Audit logging** — organization-scoped audit history for supported business operations.
- **Workforce analytics** — API integration with a separate analytics service.
- **Containerized deployment** — Docker Compose configuration for the web app, API, PostgreSQL, Redis, payroll service, and analytics service.

Some modules are exposed through separate frontend routes (`/management` and `/workspace`) rather than being fully consolidated into the main dashboard navigation. The workspace is primarily an API/testing interface, not the normal HR user experience.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend API | Node.js, TypeScript |
| ORM / database access | Prisma |
| Database | PostgreSQL |
| Cache / supporting service | Redis |
| Payroll service | Python |
| Analytics service | Python / FastAPI |
| Local deployment | Docker Compose |

## Repository layout

```text
.
├── apps/
│   ├── api/                 # Node.js / TypeScript API and Prisma schema
│   └── web/                 # Next.js frontend
├── services/
│   ├── analytics/           # Workforce analytics service
│   └── payroll/             # Payroll calculation service
├── docs/                    # Project and submission documentation
├── postman/                 # API collection/resources, if included
├── scripts/                 # Helper and verification scripts
├── docker-compose.yml
├── docker-compose.app.yml
├── .env.example
└── package.json
```

## Requirements

- Windows, macOS, or Linux
- Git
- Docker Desktop (or Docker Engine) with Docker Compose
- Sufficient disk space for images, dependencies, and PostgreSQL data

## Run locally with Docker Compose

1. Clone the repository:

   ```bash
   git clone https://github.com/1682003/PeopleCore.git
   cd PeopleCore
   ```

2. Create the local environment file from the example:

   **PowerShell**
   ```powershell
   Copy-Item .env.example .env
   ```

   **macOS / Linux**
   ```bash
   cp .env.example .env
   ```

3. Open `.env` and set the required values. Use strong local secrets. Do not commit `.env` or publish tokens/passwords.

4. Start the application:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.app.yml up -d --build
   ```

5. Check service status:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.app.yml ps
   ```

6. Open the local services:

   | Service | Local address |
   |---|---|
   | Web application | http://127.0.0.1:3203 |
   | API | http://127.0.0.1:4203 |
   | Analytics health check | http://127.0.0.1:28002/health |

To inspect logs:

```bash
docker compose -f docker-compose.yml -f docker-compose.app.yml logs --tail=100
```

To stop the services without deleting database volumes:

```bash
docker compose -f docker-compose.yml -f docker-compose.app.yml down
```

**Do not use `docker compose down -v` unless you intentionally want to delete the database volumes and their data.**

## Demo login

Demo credentials are configured in the local development environment/database and may differ between installations. Use the organization slug and administrator account supplied separately by the project owner. Do not put real passwords, API tokens, or `.env` contents in this repository.

## API and service notes

- The Node API provides the application-facing business endpoints.
- The analytics service is called by the API; its health endpoint alone does not prove that authenticated analytics calculations are working.
- Payroll calculations are handled by a separate Python service.
- Organization and audit API functionality is also represented in the frontend workspace and management routes.
- Refer to the API source and any maintained API contract/collection in the repository for the exact request and response schemas.

## Verification checklist

Before presenting a deployment as fully working, verify these items in the target environment:

- [ ] All Compose services report healthy/running.
- [ ] Administrator login succeeds with the correct organization slug.
- [ ] Employee, attendance, leave, and payroll screens load real API data.
- [ ] A payroll run and payslip download work with valid test data.
- [ ] Organization department/team endpoints work for the signed-in organization.
- [ ] Audit logs return organization-scoped records for supported actions.
- [ ] Workforce analytics calculation endpoint succeeds (not only `/health`).
- [ ] No secrets or local `.env` file are committed.

## Security and data safety

- Keep `.env` local; commit only `.env.example` with placeholder values.
- Rotate any demo password or token that has been shared publicly or exposed in logs/chat.
- Use non-production demo data for demonstrations.
- Preserve database volumes when stopping/restarting the stack. Back up PostgreSQL before performing migrations or data-changing operations.
- Audit logging covers supported application routes; it should not be represented as tamper-proof or as a complete record of every possible system action unless separately verified.

## Known integration notes

The frontend currently has multiple routes:

- `/` — primary HRMS dashboard
- `/management` — management-oriented modules
- `/workspace` — API workspace/testing interface

These are routes within the same Next.js application, not separate deployed websites. Organization and Audit are not currently consolidated into the primary dashboard navigation; use the management/workspace routes where those controls are exposed.

## License

Add the license and ownership terms applicable to this project before publishing it for reuse.
