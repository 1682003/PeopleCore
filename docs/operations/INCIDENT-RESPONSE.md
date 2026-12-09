# PeopleCore Incident Response and Simulation Guide

## Safety

Run simulations only against a local development database.
Never use real employee payroll data.
Take a database backup before any destructive test.
Never initiate real bank transfers.

## 1. Incorrect payroll total

1. Identify the affected payroll run.
2. Inspect payroll configuration and salary assignments.
3. Compare salary components and calculation inputs.
4. Reproduce the calculation using the payroll test suite.
5. Correct the rule.
6. Run regression tests.
7. Retry only if the existing run is FAILED and has no payroll records.

## 2. Duplicate payroll execution

1. Submit the same payroll period twice.
2. Confirm the API prevents duplicate completed payroll runs.
3. Inspect the existing run and its records.
4. Confirm retries do not create duplicate records.
5. Preserve logs and request IDs.

## 3. Attendance discrepancy

1. Identify employee and date range.
2. Inspect attendance events and shift assignment.
3. Check overnight shift boundaries and timezone.
4. Check corrections and audit events.
5. Correct through authorized application workflows.
6. Verify recalculated attendance.

## 4. Unauthorized salary access

1. Authenticate using a low-privilege test account.
2. Attempt to access payroll records and payslips belonging to another employee.
3. Confirm access is denied.
4. Confirm the event is recorded where audit middleware applies.
5. Never use a real employee account for this simulation.

## 5. Scheduled job failure

1. Inspect worker/container health.
2. Inspect application logs and timestamps.
3. Identify failed job and its idempotency key.
4. Correct the underlying issue.
5. Retry using the application's safe retry mechanism.
6. Verify no duplicate side effects.

## Evidence required

For each simulation record:

- Incident ID
- Environment
- Date/time
- Test account/role
- Reproduction steps
- Expected result
- Actual result
- Logs/request ID
- Root cause
- Fix
- Regression test result
- Reviewer

A written procedure is not proof that a simulation has passed.
