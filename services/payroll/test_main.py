from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from main import app, calculate_payroll, PayrollCalculationRequest

client = TestClient(app)


def sample_payload():
    return {
        "employeeId": "EMP-001",
        "currency": "INR",
        "components": [
            {
                "code": "BASIC",
                "name": "Basic Salary",
                "category": "EARNING",
                "calculationType": "FIXED",
                "fixedAmount": "30000"
            },
            {
                "code": "HRA",
                "name": "House Rent Allowance",
                "category": "EARNING",
                "calculationType": "PERCENTAGE",
                "percentageBase": "BASIC",
                "percentage": "40"
            },
            {
                "code": "BONUS",
                "name": "Bonus",
                "category": "EARNING",
                "calculationType": "FIXED",
                "fixedAmount": "5000"
            },
            {
                "code": "PF",
                "name": "Provident Fund",
                "category": "DEDUCTION",
                "calculationType": "PERCENTAGE",
                "percentageBase": "BASIC",
                "percentage": "12"
            },
            {
                "code": "PT",
                "name": "Professional Tax",
                "category": "DEDUCTION",
                "calculationType": "FIXED",
                "fixedAmount": "200"
            }
        ]
    }


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_basic_payroll_calculation():
    response = client.post("/calculate", json=sample_payload())

    assert response.status_code == 200

    summary = response.json()["data"]["summary"]

    assert Decimal(summary["basicSalary"]) == Decimal("30000.00")
    assert Decimal(summary["grossEarnings"]) == Decimal("47000.00")
    assert Decimal(summary["totalDeductions"]) == Decimal("3800.00")
    assert Decimal(str(summary["netPay"])) == Decimal("43200.00")


def test_gross_based_percentage_earning():
    payload = sample_payload()

    payload["components"].append({
        "code": "SPECIAL",
        "category": "EARNING",
        "calculationType": "PERCENTAGE",
        "percentageBase": "GROSS",
        "percentage": "10"
    })

    response = client.post("/calculate", json=payload)

    assert response.status_code == 200

    summary = response.json()["data"]["summary"]

    # Preliminary gross = 30,000 + 12,000 + 5,000 = 47,000
    # Special = 10% of 47,000 = 4,700
    assert Decimal(summary["grossEarnings"]) == Decimal("51700.00")
    assert Decimal(str(summary["netPay"])) == Decimal("47900.00")


def test_gross_based_percentage_deduction():
    payload = sample_payload()

    payload["components"].append({
        "code": "INSURANCE",
        "category": "DEDUCTION",
        "calculationType": "PERCENTAGE",
        "percentageBase": "GROSS",
        "percentage": "2"
    })

    response = client.post("/calculate", json=payload)

    assert response.status_code == 200

    summary = response.json()["data"]["summary"]

    # 2% of 47,000 = 940
    assert Decimal(summary["totalDeductions"]) == Decimal("4740.00")
    assert Decimal(str(summary["netPay"])) == Decimal("42260.00")


def test_duplicate_component_rejected():
    payload = sample_payload()
    payload["components"].append(payload["components"][0])

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_invalid_percentage_rejected():
    payload = sample_payload()
    payload["components"][1]["percentage"] = "150"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_missing_basic_salary_rejected():
    payload = sample_payload()
    payload["components"] = [
        item for item in payload["components"]
        if item["code"] != "BASIC"
    ]

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_negative_fixed_amount_rejected():
    payload = sample_payload()
    payload["components"][0]["fixedAmount"] = "-100"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_rounding_is_correct():
    payload = {
        "currency": "INR",
        "components": [
            {
                "code": "BASIC",
                "category": "EARNING",
                "calculationType": "FIXED",
                "fixedAmount": "100.01"
            },
            {
                "code": "PF",
                "category": "DEDUCTION",
                "calculationType": "PERCENTAGE",
                "percentageBase": "BASIC",
                "percentage": "12"
            }
        ]
    }

    response = client.post("/calculate", json=payload)

    assert response.status_code == 200

    summary = response.json()["data"]["summary"]

    assert Decimal(summary["totalDeductions"]) == Decimal("12.00")
    assert Decimal(str(summary["netPay"])) == Decimal("88.01")


def test_calculation_does_not_modify_input():
    payload = PayrollCalculationRequest.model_validate(sample_payload())

    original = payload.model_dump()

    calculate_payroll(payload)

    assert payload.model_dump() == original

def test_non_finite_fixed_amount_rejected():
    payload = sample_payload()
    payload["components"][0]["fixedAmount"] = "NaN"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_infinity_percentage_rejected():
    payload = sample_payload()
    payload["components"][1]["percentage"] = "Infinity"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_basic_percentage_earning_rejected():
    payload = sample_payload()
    payload["components"][0]["calculationType"] = "PERCENTAGE"
    payload["components"][0]["fixedAmount"] = None
    payload["components"][0]["percentage"] = "100"
    payload["components"][0]["percentageBase"] = "GROSS"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_excessive_fixed_amount_rejected():
    payload = sample_payload()
    payload["components"][0]["fixedAmount"] = "10000000000"

    response = client.post("/calculate", json=payload)

    assert response.status_code == 422


def test_money_values_are_returned_as_strings():
    response = client.post("/calculate", json=sample_payload())

    assert response.status_code == 200

    summary = response.json()["data"]["summary"]

    assert summary["basicSalary"] == "30000.00"
    assert summary["grossEarnings"] == "47000.00"
    assert summary["totalDeductions"] == "3800.00"
    assert summary["netPay"] == "43200.00"


def test_fixed_amount_upper_boundary():
    payload = {
        "currency": "INR",
        "components": [
            {
                "code": "BASIC",
                "category": "EARNING",
                "calculationType": "FIXED",
                "fixedAmount": "9999999999.99",
            }
        ],
    }

    response = client.post("/calculate", json=payload)

    assert response.status_code == 200
    assert response.json()["data"]["summary"]["netPay"] == "9999999999.99"