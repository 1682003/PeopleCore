from datetime import date
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
import os

app = FastAPI(
    title="PeopleCore Workforce Analytics",
    description="Organization-level workforce analytics engine",
    version="1.0.0",
)

INTERNAL_TOKEN = os.getenv("ANALYTICS_INTERNAL_TOKEN", "")


def verify_internal_token(
    x_internal_token: str = Header(default=""),
):
    if not INTERNAL_TOKEN or x_internal_token != INTERNAL_TOKEN:
        raise HTTPException(
            status_code=401,
            detail="Invalid internal service credentials",
        )


class DepartmentCount(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    count: int = Field(ge=0)


class WorkforceAnalyticsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    periodStart: date
    periodEnd: date

    totalEmployees: int = Field(ge=0)
    activeEmployees: int = Field(ge=0)
    inactiveEmployees: int = Field(ge=0)

    departments: list[DepartmentCount] = Field(default_factory=list)

    attendanceTotal: int = Field(ge=0)
    attendanceByStatus: dict[str, int] = Field(default_factory=dict)

    leaveTotal: int = Field(ge=0)
    leaveByStatus: dict[str, int] = Field(default_factory=dict)

    hiresInPeriod: int = Field(default=0, ge=0)
    exitsInPeriod: int = Field(default=0, ge=0)

    @classmethod
    def validate_counts(cls, value):
        return value


@app.get("/health")
def health():
    return {
        "success": True,
        "service": "peoplecore-workforce-analytics",
        "status": "healthy",
    }


@app.post(
    "/analytics/workforce",
    dependencies=[Depends(verify_internal_token)],
)
def workforce_analytics(payload: WorkforceAnalyticsRequest):
    if payload.periodEnd < payload.periodStart:
        raise HTTPException(
            status_code=422,
            detail="periodEnd must not precede periodStart",
        )

    if payload.activeEmployees + payload.inactiveEmployees > payload.totalEmployees:
        raise HTTPException(
            status_code=422,
            detail="Employee status totals exceed totalEmployees",
        )

    if sum(item.count for item in payload.departments) > payload.totalEmployees:
        raise HTTPException(
            status_code=422,
            detail="Department totals exceed totalEmployees",
        )

    if sum(payload.attendanceByStatus.values()) > payload.attendanceTotal:
        raise HTTPException(
            status_code=422,
            detail="Attendance status totals exceed attendanceTotal",
        )

    if sum(payload.leaveByStatus.values()) > payload.leaveTotal:
        raise HTTPException(
            status_code=422,
            detail="Leave status totals exceed leaveTotal",
        )

    attendance_present = payload.attendanceByStatus.get("PRESENT", 0)
    attendance_absent = payload.attendanceByStatus.get("ABSENT", 0)
    attendance_late = payload.attendanceByStatus.get("LATE", 0)

    attendance_rate = (
        round(attendance_present / payload.attendanceTotal * 100, 2)
        if payload.attendanceTotal
        else 0.0
    )

    leave_approved = payload.leaveByStatus.get("APPROVED", 0)
    leave_pending = payload.leaveByStatus.get("PENDING", 0)
    leave_rejected = payload.leaveByStatus.get("REJECTED", 0)

    turnover_rate = (
        round(
            payload.exitsInPeriod
            / max(payload.totalEmployees, 1)
            * 100,
            2,
        )
        if payload.totalEmployees
        else 0.0
    )

    return {
        "success": True,
        "data": {
            "period": {
                "start": payload.periodStart.isoformat(),
                "end": payload.periodEnd.isoformat(),
            },
            "headcount": {
                "total": payload.totalEmployees,
                "active": payload.activeEmployees,
                "inactive": payload.inactiveEmployees,
                "byDepartment": [
                    item.model_dump()
                    for item in payload.departments
                ],
            },
            "attendance": {
                "total": payload.attendanceTotal,
                "byStatus": payload.attendanceByStatus,
                "present": attendance_present,
                "absent": attendance_absent,
                "late": attendance_late,
                "attendanceRatePercent": attendance_rate,
            },
            "leave": {
                "total": payload.leaveTotal,
                "byStatus": payload.leaveByStatus,
                "approved": leave_approved,
                "pending": leave_pending,
                "rejected": leave_rejected,
            },
            "movement": {
                "hires": payload.hiresInPeriod,
                "exits": payload.exitsInPeriod,
                "turnoverRatePercent": turnover_rate,
            },
        },
    }
