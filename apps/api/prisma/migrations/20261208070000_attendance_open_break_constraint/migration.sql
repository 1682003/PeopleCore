CREATE UNIQUE INDEX "AttendanceBreak_one_open_per_attendance"
ON "AttendanceBreak" ("organizationId", "attendanceId")
WHERE "endedAt" IS NULL;