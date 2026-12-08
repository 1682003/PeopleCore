# PeopleCore API Route Reference

Generated automatically from Express router declarations.

> Automatically extracted from Express router declarations.
> This document is a route inventory, not a complete OpenAPI contract.
> Request schemas, response schemas and permission details must be
> verified in the corresponding source files.

## API Base URL

`http://localhost:4202`

## Authentication

Business endpoints require authentication and applicable permissions.
Authentication and authorization middleware are enforced by the API.
Do not assume every endpoint is accessible to every role.

## Route Summary

| Module | Extracted routes |
|---|---:|
| Authentication | 4 |
| Employees | 5 |
| Onboarding | 6 |
| Documents | 4 |
| Audit | 2 |
| Analytics | 1 |
| Attendance | 8 |
| Shifts | 9 |
| Leave | 17 |
| Payroll | 22 |
| Organization | 10 |

**Total extracted route declarations: 88**

## Endpoint Inventory

| Module | Method | Full path | Source file |
|---|---|---|---|
| Analytics | `GET` | `/analytics/workforce` | `apps/api/src/analytics/analytics.routes.ts` |
| Attendance | `GET` | `/attendance/` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `GET` | `/attendance/:attendanceId/events` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `PATCH` | `/attendance/:attendanceId/status` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `POST` | `/attendance/breaks/end` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `POST` | `/attendance/breaks/start` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `POST` | `/attendance/clock-in` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `POST` | `/attendance/clock-out` | `apps/api/src/attendance/attendance.routes.ts` |
| Attendance | `GET` | `/attendance/me` | `apps/api/src/attendance/attendance.routes.ts` |
| Audit | `GET` | `/audit/` | `apps/api/src/audit/audit.routes.ts` |
| Audit | `GET` | `/audit/:id` | `apps/api/src/audit/audit.routes.ts` |
| Authentication | `POST` | `/auth/login` | `apps/api/src/auth/auth.routes.ts` |
| Authentication | `POST` | `/auth/logout` | `apps/api/src/auth/auth.routes.ts` |
| Authentication | `GET` | `/auth/me` | `apps/api/src/auth/auth.routes.ts` |
| Authentication | `POST` | `/auth/refresh` | `apps/api/src/auth/auth.routes.ts` |
| Documents | `GET` | `/documents/` | `apps/api/src/documents/documents.routes.ts` |
| Documents | `GET` | `/documents/:documentId/download` | `apps/api/src/documents/documents.routes.ts` |
| Documents | `PATCH` | `/documents/:documentId/verify` | `apps/api/src/documents/documents.routes.ts` |
| Documents | `POST` | `/documents/:employeeId/upload` | `apps/api/src/documents/documents.routes.ts` |
| Employees | `GET` | `/employees/` | `apps/api/src/employees/employees.routes.ts` |
| Employees | `POST` | `/employees/` | `apps/api/src/employees/employees.routes.ts` |
| Employees | `GET` | `/employees/:employeeId` | `apps/api/src/employees/employees.routes.ts` |
| Employees | `PATCH` | `/employees/:employeeId` | `apps/api/src/employees/employees.routes.ts` |
| Employees | `PATCH` | `/employees/:employeeId/deactivate` | `apps/api/src/employees/employees.routes.ts` |
| Leave | `POST` | `/leave/balances` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/balances/:employeeId` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/balances/me` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/holidays` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `POST` | `/leave/holidays` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `PATCH` | `/leave/holidays/:holidayId` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `PATCH` | `/leave/holidays/:holidayId/deactivate` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/ledger/:employeeId` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/ledger/me` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/requests` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `POST` | `/leave/requests` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `PATCH` | `/leave/requests/:requestId/approve` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `PATCH` | `/leave/requests/:requestId/cancel` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `PATCH` | `/leave/requests/:requestId/reject` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/requests/me` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `GET` | `/leave/types` | `apps/api/src/leave/leave.routes.ts` |
| Leave | `POST` | `/leave/types` | `apps/api/src/leave/leave.routes.ts` |
| Onboarding | `GET` | `/onboarding/` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Onboarding | `POST` | `/onboarding/:employeeId` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Onboarding | `GET` | `/onboarding/:recordId` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Onboarding | `PATCH` | `/onboarding/:recordId` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Onboarding | `POST` | `/onboarding/:recordId/tasks` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Onboarding | `PATCH` | `/onboarding/:recordId/tasks/:taskId` | `apps/api/src/onboarding/onboarding.routes.ts` |
| Organization | `GET` | `/departments` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `POST` | `/departments` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `GET` | `/departments/:departmentId` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `PATCH` | `/departments/:departmentId` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `PATCH` | `/departments/:departmentId/deactivate` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `GET` | `/teams` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `POST` | `/teams` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `GET` | `/teams/:teamId` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `PATCH` | `/teams/:teamId` | `apps/api/src/organization/organization.routes.ts` |
| Organization | `PATCH` | `/teams/:teamId/deactivate` | `apps/api/src/organization/organization.routes.ts` |
| Payroll | `GET` | `/payroll/assignments` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/assignments` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `PATCH` | `/payroll/assignments/:assignmentId/end` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/assignments/me` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/calculate/:employeeId` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/calculate/me` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/components` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/components` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `PATCH` | `/payroll/components/:componentId` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/configuration` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `PUT` | `/payroll/configuration` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/records/:recordId/payslip.pdf` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/records/me` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/records/me/:recordId/payslip.pdf` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/runs` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/runs` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/runs/:runId` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/runs/:runId/records` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `GET` | `/payroll/structures` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/structures` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `POST` | `/payroll/structures/:structureId/components` | `apps/api/src/payroll/payroll.routes.ts` |
| Payroll | `DELETE` | `/payroll/structures/:structureId/components/:componentId` | `apps/api/src/payroll/payroll.routes.ts` |
| Shifts | `GET` | `/shifts/assignments` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `POST` | `/shifts/assignments` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `PATCH` | `/shifts/assignments/:id/end` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `GET` | `/shifts/my` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `GET` | `/shifts/preview/:id` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `GET` | `/shifts/templates` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `POST` | `/shifts/templates` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `GET` | `/shifts/templates/:id` | `apps/api/src/shifts/shifts.routes.ts` |
| Shifts | `PATCH` | `/shifts/templates/:id` | `apps/api/src/shifts/shifts.routes.ts` |

## Important limitations

- Routes declared through `router.route()` may not appear in this inventory.
- Dynamically constructed route paths may not be extracted.
- This generator does not infer request or response schemas.
- Permission requirements must be checked in middleware and route handlers.
- Verify generated paths against the mounted routers before external use.
