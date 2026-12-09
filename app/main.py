from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

from . import repository
from .database import init_db
from .models import (
    CategoryCreate,
    ExpenseCreate,
    ExpenseUpdate,
    SettlementAction,
    SettingsUpdate,
    IncomeCreate,
    SavingsCreate,
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(_: FastAPI):
    if os.environ.get("MY_EXPENSE_DB_PATH"):
        init_db()
    yield


app = FastAPI(title="My Expense Tracker", version="1.0.0", lifespan=lifespan)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": "My Expense Tracker", "user": "Kaviya"}


@app.get("/api/dashboard")
def api_dashboard(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
):
    return repository.get_dashboard_summary(year=year, month=month)


@app.get("/api/analytics")
def api_analytics(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
):
    return repository.get_analytics(year=year, month=month)


@app.get("/api/expenses")
def api_list_expenses(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    paid_by: Optional[str] = Query(default=None),
    expense_type: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
):
    return {
        "items": repository.list_expenses(
            year=year,
            month=month,
            category=category,
            paid_by=paid_by,
            expense_type=expense_type,
            search=search,
        )
    }


@app.post("/api/expenses", status_code=201)
def api_create_expense(payload: ExpenseCreate):
    try:
        return repository.create_expense(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/expenses/{expense_id}")
def api_get_expense(expense_id: int):
    exp = repository.get_expense(expense_id)
    if not exp:
        raise HTTPException(status_code=404, detail="Expense not found")
    return exp


@app.put("/api/expenses/{expense_id}")
def api_update_expense(expense_id: int, payload: ExpenseUpdate):
    try:
        updated = repository.update_expense(expense_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Expense not found")
    return updated


@app.delete("/api/expenses/{expense_id}")
def api_delete_expense(expense_id: int):
    if not repository.delete_expense(expense_id):
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"deleted": True, "id": expense_id}


@app.get("/api/settlements")
def api_list_settlements(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
    direction: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    member: Optional[str] = Query(default=None),
):
    return repository.list_settlements(
        year=year,
        month=month,
        direction=direction,
        status=status,
        member=member,
    )


@app.patch("/api/settlements/{settlement_id}")
def api_update_settlement(settlement_id: int, action: SettlementAction):
    try:
        updated = repository.update_settlement_status(settlement_id, action)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Settlement not found")
    return updated


@app.get("/api/settings")
def api_get_settings():
    return repository.get_settings()


@app.put("/api/settings")
def api_update_settings(payload: SettingsUpdate):
    return repository.update_settings(payload)


@app.post("/api/categories", status_code=201)
def api_add_category(payload: CategoryCreate):
    try:
        return repository.add_category(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.delete("/api/categories/{category_id}")
def api_delete_category(category_id: int):
    try:
        deleted = repository.delete_category(category_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Category not found")
    return {"deleted": True}



@app.post("/api/data/clear")
def api_clear_data():
    repository.clear_all_data()
    return {"status": "cleared"}


@app.get("/api/export/csv")
def api_export_csv(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    paid_by: Optional[str] = Query(default=None),
    expense_type: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
):
    content = repository.export_expenses_csv(
        year=year,
        month=month,
        category=category,
        paid_by=paid_by,
        expense_type=expense_type,
        search=search,
    )
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kaviya_expenses.csv"'},
    )


@app.get("/api/export/xlsx")
def api_export_xlsx(
    year: Optional[str] = Query(default=None),
    month: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    paid_by: Optional[str] = Query(default=None),
    expense_type: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
):
    content = repository.export_expenses_xlsx(
        year=year,
        month=month,
        category=category,
        paid_by=paid_by,
        expense_type=expense_type,
        search=search,
    )
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="kaviya_expenses.xlsx"'},
    )


# ---------------------------------------------------------------- savings
@app.get("/api/income")
def api_list_income(year: Optional[str] = None, month: Optional[str] = None):
    return {"items": repository.list_income(year=year, month=month)}


@app.post("/api/income", status_code=201)
def api_create_income(payload: IncomeCreate):
    return repository.create_income(payload)


@app.delete("/api/income/{income_id}")
def api_delete_income(income_id: int):
    if not repository.delete_income(income_id):
        raise HTTPException(status_code=404, detail="Income entry not found")
    return {"deleted": True, "id": income_id}


@app.get("/api/savings")
def api_list_savings(year: Optional[str] = None, month: Optional[str] = None):
    return {"items": repository.list_savings(year=year, month=month)}


@app.post("/api/savings", status_code=201)
def api_create_savings(payload: SavingsCreate):
    return repository.create_savings(payload)


@app.delete("/api/savings/{savings_id}")
def api_delete_savings(savings_id: int):
    if not repository.delete_savings(savings_id):
        raise HTTPException(status_code=404, detail="Savings entry not found")
    return {"deleted": True, "id": savings_id}


if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
    app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="frontend")
