from datetime import date

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)

TOKEN = "test-internal-token"


def payload():
    return {
        "periodStart": "2026-01-01",
        "periodEnd": "2026-01-31",
        "totalEmployees": 100,
        "activeEmployees": 90,
        "inactiveEmployees": 10,
        "departments": [
            {"name": "Engineering", "count": 40},
            {"name": "HR", "count": 10},
        ],
        "attendanceTotal": 80,
        "attendanceByStatus": {
            "PRESENT": 65,
            "ABSENT": 10,
            "LATE": 5,
        },
        "leaveTotal": 20,
        "leaveByStatus": {
            "APPROVED": 12,
            "PENDING": 5,
            "REJECTED": 3,
        },
        "hiresInPeriod": 5,
        "exitsInPeriod": 2,
    }


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_analytics_requires_internal_token(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    response = client.post("/analytics/workforce", json=payload())

    assert response.status_code == 401


def test_workforce_analytics(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    response = client.post(
        "/analytics/workforce",
        json=payload(),
        headers={"X-Internal-Token": TOKEN},
    )

    assert response.status_code == 200

    data = response.json()["data"]

    assert data["headcount"]["total"] == 100
    assert data["headcount"]["active"] == 90
    assert data["attendance"]["attendanceRatePercent"] == 81.25
    assert data["leave"]["approved"] == 12
    assert data["movement"]["hires"] == 5
    assert data["movement"]["exits"] == 2
    assert data["movement"]["turnoverRatePercent"] == 2.0


def test_invalid_period_rejected(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    body = payload()
    body["periodStart"] = "2026-02-01"
    body["periodEnd"] = "2026-01-01"

    response = client.post(
        "/analytics/workforce",
        json=body,
        headers={"X-Internal-Token": TOKEN},
    )

    assert response.status_code == 422


def test_department_total_cannot_exceed_headcount(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    body = payload()
    body["departments"] = [
        {"name": "Engineering", "count": 101}
    ]

    response = client.post(
        "/analytics/workforce",
        json=body,
        headers={"X-Internal-Token": TOKEN},
    )

    assert response.status_code == 422


def test_attendance_total_validation(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    body = payload()
    body["attendanceByStatus"]["PRESENT"] = 100

    response = client.post(
        "/analytics/workforce",
        json=body,
        headers={"X-Internal-Token": TOKEN},
    )

    assert response.status_code == 422


def test_extra_fields_rejected(monkeypatch):
    monkeypatch.setattr("main.INTERNAL_TOKEN", TOKEN)

    body = payload()
    body["salaryData"] = {"salary": 50000}

    response = client.post(
        "/analytics/workforce",
        json=body,
        headers={"X-Internal-Token": TOKEN},
    )

    assert response.status_code == 422
