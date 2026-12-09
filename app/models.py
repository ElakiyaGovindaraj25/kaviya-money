from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator

PRIMARY_USER = "Kaviya"
HOUSE_MEMBERS = ["Kaviya", "Elakiya", "Vaishali", "Swathi"]

DEFAULT_CATEGORIES = [
    "Rent",
    "Groceries",
    "Electricity",
    "Water",
    "Gas",
    "Internet",
    "Food",
    "Cleaning",
    "Personal",
    "Other",
]

ExpenseType = Literal["shared", "personal"]
SplitType = Literal["equal", "custom_amount", "custom_percentage"]
SettlementDirection = Literal["payable", "receivable"]
SettlementStatus = Literal["pending", "paid", "received"]
SavingsKind = Literal["deposit", "withdraw"]
AlertLevel = Literal["info", "warn", "danger", "good"]

DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"

# Settings keys that hold a money amount Kaviya chooses herself.
# None means "not set yet" — the app never invents a value for these.
MONEY_SETTING_KEYS = [
    "monthly_budget",
    "shared_limit",
    "savings_target",
    "savings_goal",
    "low_balance_alert",
    "opening_balance",
]


class ExpenseCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    total_amount: float = Field(..., gt=0, le=10_000_000)
    date: str = Field(..., pattern=DATE_PATTERN)
    category: str = Field(..., min_length=1, max_length=60)
    paid_by: str
    expense_type: ExpenseType
    shared_among: List[str] = Field(default_factory=list)
    split_type: SplitType = "equal"
    custom_values: Dict[str, float] = Field(default_factory=dict)
    notes: str = Field(default="", max_length=300)

    @field_validator("name", "category", "notes", mode="before")
    @classmethod
    def strip_text(cls, v: object) -> str:
        return str(v or "").strip()

    @field_validator("paid_by")
    @classmethod
    def valid_payer(cls, v: str) -> str:
        if v not in HOUSE_MEMBERS:
            raise ValueError(f"paid_by must be one of {HOUSE_MEMBERS}")
        return v

    @field_validator("shared_among")
    @classmethod
    def valid_members(cls, v: List[str]) -> List[str]:
        seen: List[str] = []
        for m in v:
            if m not in HOUSE_MEMBERS:
                raise ValueError(f"Invalid member '{m}'. Must be one of {HOUSE_MEMBERS}")
            if m not in seen:
                seen.append(m)
        return seen


class ExpenseUpdate(ExpenseCreate):
    pass


class SettlementAction(BaseModel):
    status: SettlementStatus
    payment_date: Optional[str] = Field(default=None, pattern=DATE_PATTERN)


class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=50)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: object) -> str:
        val = str(v or "").strip()
        if not val:
            raise ValueError("Category name cannot be empty")
        return val


class SettingsUpdate(BaseModel):
    """Every field is optional. Send a field as null to clear it ("not set").

    Only the fields actually sent are changed (see `model_dump(exclude_unset=True)`).
    """

    monthly_budget: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    shared_limit: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    shared_limit_excludes_rent: Optional[bool] = None
    category_limits: Optional[Dict[str, float]] = None
    savings_target: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    savings_goal: Optional[float] = Field(default=None, ge=0, le=100_000_000)
    low_balance_alert: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    opening_balance: Optional[float] = Field(default=None, ge=-10_000_000, le=100_000_000)
    opening_balance_date: Optional[str] = Field(default=None, pattern=DATE_PATTERN)
    alert_email: Optional[str] = Field(default=None, max_length=200)
    email_alerts_enabled: Optional[bool] = None
    default_shared_among: Optional[List[str]] = None

    @field_validator("default_shared_among")
    @classmethod
    def validate_default_members(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return None
        cleaned: List[str] = []
        for m in v:
            if m not in HOUSE_MEMBERS:
                raise ValueError(f"Invalid member '{m}'")
            if m not in cleaned:
                cleaned.append(m)
        if not cleaned:
            raise ValueError("At least one default member must be selected")
        return cleaned

    @field_validator("category_limits")
    @classmethod
    def validate_category_limits(cls, v: Optional[Dict[str, float]]) -> Optional[Dict[str, float]]:
        if v is None:
            return None
        cleaned: Dict[str, float] = {}
        for cat, amt in v.items():
            name = str(cat).strip()
            if not name:
                continue
            val = float(amt)
            if val < 0:
                raise ValueError(f"Limit for {name} cannot be negative")
            if val > 0:
                cleaned[name] = round(val, 2)
        return cleaned

    @field_validator("alert_email", mode="before")
    @classmethod
    def validate_email(cls, v: object) -> Optional[str]:
        if v is None:
            return None
        val = str(v).strip()
        if not val:
            return None
        import re

        if not re.match(EMAIL_PATTERN, val):
            raise ValueError("Please enter a valid email address")
        return val


class IncomeCreate(BaseModel):
    amount: float = Field(..., gt=0, le=100_000_000)
    date: str = Field(..., pattern=DATE_PATTERN)
    source: str = Field(default="Salary", max_length=60)
    notes: str = Field(default="", max_length=300)

    @field_validator("source", "notes", mode="before")
    @classmethod
    def strip_text(cls, v: object) -> str:
        return str(v or "").strip()


class SavingsCreate(BaseModel):
    amount: float = Field(..., gt=0, le=100_000_000)
    date: str = Field(..., pattern=DATE_PATTERN)
    kind: SavingsKind = "deposit"
    notes: str = Field(default="", max_length=300)

    @field_validator("notes", mode="before")
    @classmethod
    def strip_text(cls, v: object) -> str:
        return str(v or "").strip()


class AlertNotify(BaseModel):
    """An alert the app raised. `key` is unique per alert per month (e.g. 2026-12:shared:50),
    so each one is emailed at most once."""

    key: str = Field(..., min_length=3, max_length=120)
    level: AlertLevel = "info"
    title: str = Field(..., min_length=1, max_length=160)
    message: str = Field(..., min_length=1, max_length=1000)
