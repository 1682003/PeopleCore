from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import FastAPI
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

app = FastAPI(
    title="PeopleCore Payroll Service",
    description="Configurable payroll calculation engine",
    version="1.2.0",
)

ZERO = Decimal("0")
HUNDRED = Decimal("100")
CENT = Decimal("0.01")
MAX_AMOUNT = Decimal("9999999999.99")


def money(value: Decimal) -> Decimal:
    if not value.is_finite():
        raise ValueError("Monetary values must be finite")
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def money_string(value: Decimal) -> str:
    return format(money(value), ".2f")


class SalaryComponentInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    code: str = Field(
        min_length=1,
        max_length=50,
        pattern=r"^[A-Za-z0-9_-]+$",
    )
    name: str = Field(default="", max_length=120)

    category: Literal["EARNING", "DEDUCTION"]
    calculationType: Literal["FIXED", "PERCENTAGE"]

    percentageBase: Literal["BASIC", "GROSS"] | None = None

    fixedAmount: Decimal | None = None
    percentage: Decimal | None = None

    @field_validator("fixedAmount", "percentage")
    @classmethod
    def validate_finite_decimal(cls, value):
        if value is not None and not value.is_finite():
            raise ValueError("Decimal values must be finite")
        return value

    @model_validator(mode="after")
    def validate_calculation(self):
        if self.calculationType == "FIXED":
            if (
                self.fixedAmount is None
                or not (ZERO < self.fixedAmount <= MAX_AMOUNT)
            ):
                raise ValueError(
                    "FIXED components require a valid positive fixedAmount"
                )

            if self.percentage is not None or self.percentageBase is not None:
                raise ValueError(
                    "FIXED components cannot contain percentage settings"
                )

        elif self.calculationType == "PERCENTAGE":
            if (
                self.percentage is None
                or not (ZERO < self.percentage <= HUNDRED)
            ):
                raise ValueError(
                    "Percentage must be greater than 0 and at most 100"
                )

            if self.percentageBase is None:
                raise ValueError(
                    "Percentage components require percentageBase"
                )

            if self.fixedAmount is not None:
                raise ValueError(
                    "PERCENTAGE components cannot contain fixedAmount"
                )

        return self


class PayrollCalculationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    employeeId: str | None = None
    currency: str = Field(default="INR", pattern=r"^[A-Z]{3}$")
    components: list[SalaryComponentInput] = Field(
        min_length=1,
        max_length=100,
    )

    @model_validator(mode="after")
    def validate_components(self):
        codes = [item.code.upper() for item in self.components]

        if len(codes) != len(set(codes)):
            raise ValueError(
                "Duplicate salary component codes are not allowed"
            )

        basic_components = [
            item
            for item in self.components
            if item.code.upper() == "BASIC"
            and item.category == "EARNING"
        ]

        if basic_components:
            basic = basic_components[0]

            if basic.calculationType != "FIXED":
                raise ValueError(
                    "BASIC earning must use FIXED calculation"
                )

        basic_percentage_used = any(
            item.percentageBase == "BASIC"
            for item in self.components
            if item.calculationType == "PERCENTAGE"
        )

        if basic_percentage_used and not basic_components:
            raise ValueError(
                "A BASIC earning component is required for BASIC-based calculations"
            )

        return self


def calculate_payroll(payload: PayrollCalculationRequest) -> dict:
    components = payload.components

    earnings = []
    deductions = []

    fixed_earnings = [
        item for item in components
        if item.category == "EARNING"
        and item.calculationType == "FIXED"
    ]

    fixed_deductions = [
        item for item in components
        if item.category == "DEDUCTION"
        and item.calculationType == "FIXED"
    ]

    def make_line(item, amount, base=None):
        return {
            "code": item.code.upper(),
            "name": item.name or item.code,
            "category": item.category,
            "calculationType": item.calculationType,
            "percentageBase": item.percentageBase,
            "percentage": (
                format(item.percentage, "f")
                if item.percentage is not None
                else None
            ),
            "baseAmount": (
                money_string(base) if base is not None else None
            ),
            "amount": money_string(amount),
        }

    # 1. Fixed earnings.
    for item in fixed_earnings:
        earnings.append(make_line(item, item.fixedAmount))

    # 2. Fixed deductions.
    for item in fixed_deductions:
        deductions.append(make_line(item, item.fixedAmount))

    # 3. Basic salary.
    basic_salary = sum(
        (
            Decimal(line["amount"])
            for line in earnings
            if line["code"] == "BASIC"
        ),
        ZERO,
    )

    # 4. BASIC-based percentage earnings.
    basic_percentage_earnings = [
        item for item in components
        if item.category == "EARNING"
        and item.calculationType == "PERCENTAGE"
        and item.percentageBase == "BASIC"
    ]

    for item in basic_percentage_earnings:
        amount = money(
            basic_salary * item.percentage / HUNDRED
        )
        earnings.append(make_line(item, amount, basic_salary))

    # 5. Preliminary gross.
    preliminary_gross = sum(
        (Decimal(line["amount"]) for line in earnings),
        ZERO,
    )

    # GROSS-based earnings use the same preliminary gross.
    # This avoids circular calculations.
    gross_percentage_earnings = [
        item for item in components
        if item.category == "EARNING"
        and item.calculationType == "PERCENTAGE"
        and item.percentageBase == "GROSS"
    ]

    for item in gross_percentage_earnings:
        amount = money(
            preliminary_gross * item.percentage / HUNDRED
        )
        earnings.append(
            make_line(item, amount, preliminary_gross)
        )

    gross_earnings = money(
        sum(
            (Decimal(line["amount"]) for line in earnings),
            ZERO,
        )
    )

    # 6. Percentage deductions.
    percentage_deductions = [
        item for item in components
        if item.category == "DEDUCTION"
        and item.calculationType == "PERCENTAGE"
    ]

    for item in percentage_deductions:
        base = (
            basic_salary
            if item.percentageBase == "BASIC"
            else gross_earnings
        )

        amount = money(base * item.percentage / HUNDRED)
        deductions.append(make_line(item, amount, base))

    total_deductions = money(
        sum(
            (Decimal(line["amount"]) for line in deductions),
            ZERO,
        )
    )

    net_pay = money(gross_earnings - total_deductions)

    return {
        "employeeId": payload.employeeId,
        "currency": payload.currency,
        "earnings": earnings,
        "deductions": deductions,
        "summary": {
            "basicSalary": money_string(basic_salary),
            "grossEarnings": money_string(gross_earnings),
            "totalDeductions": money_string(total_deductions),
            "netPay": money_string(net_pay),
        },
    }


@app.get("/health")
def health():
    return {
        "success": True,
        "service": "peoplecore-payroll",
        "status": "healthy",
    }


@app.post("/calculate")
def calculate(payload: PayrollCalculationRequest):
    result = calculate_payroll(payload)

    return {
        "success": True,
        "data": result,
    }