from __future__ import annotations

import io
import os
import tempfile
import unittest
from pathlib import Path

from openpyxl import load_workbook

from app import main as api_routes
from app.calculations import compute_expense_breakdown
from app.database import init_db
from app.models import (
    ExpenseCreate,
    ExpenseUpdate,
    IncomeCreate,
    SavingsCreate,
    SettlementAction,
    SettingsUpdate,
)

ALL_FOUR = ["Kaviya", "Elakiya", "Vaishali", "Swathi"]


class ExpenseTrackerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test_expenses.db"
        os.environ["MY_EXPENSE_DB_PATH"] = str(self.db_path)
        init_db(self.db_path, seed=False)

    def tearDown(self) -> None:
        os.environ.pop("MY_EXPENSE_DB_PATH", None)
        self.tmp_dir.cleanup()

    def test_scenario_1_kaviya_paid_shared_among_four(self) -> None:
        data = api_routes.api_create_expense(
            ExpenseCreate(
                name="Groceries",
                total_amount=1200,
                date="2026-11-10",
                category="Groceries",
                paid_by="Kaviya",
                expense_type="shared",
                shared_among=ALL_FOUR,
                split_type="equal",
            )
        )
        self.assertEqual(data["my_share"], 300.0)
        self.assertEqual(len(data["settlements"]), 3)
        self.assertTrue(
            all(s["direction"] == "receivable" and s["amount"] == 300.0 for s in data["settlements"])
        )

        dash = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash["cards"]["total_monthly_spending"], 300.0)
        self.assertEqual(dash["cards"]["total_shared_expenses"], 300.0)
        self.assertEqual(dash["cards"]["amount_others_owe_me"], 900.0)
        self.assertEqual(dash["cards"]["pending_amount_to_pay"], 0.0)

    def test_scenario_2_friend_paid_shared_among_four(self) -> None:
        data = api_routes.api_create_expense(
            ExpenseCreate(
                name="Electricity Bill",
                total_amount=2000,
                date="2026-11-12",
                category="Electricity",
                paid_by="Vaishali",
                expense_type="shared",
                shared_among=ALL_FOUR,
                split_type="equal",
            )
        )
        self.assertEqual(data["my_share"], 500.0)
        # Only Kaviya's payable settlement to Vaishali is stored (never Elakiya/Swathi balances)
        self.assertEqual(len(data["settlements"]), 1)
        self.assertEqual(data["settlements"][0]["direction"], "payable")
        self.assertEqual(data["settlements"][0]["other_member"], "Vaishali")
        self.assertEqual(data["settlements"][0]["amount"], 500.0)

        dash = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash["cards"]["total_monthly_spending"], 500.0)
        self.assertEqual(dash["cards"]["pending_amount_to_pay"], 500.0)
        self.assertEqual(dash["cards"]["amount_others_owe_me"], 0.0)

    def test_scenario_3_personal_expense(self) -> None:
        data = api_routes.api_create_expense(
            ExpenseCreate(
                name="Personal Skincare",
                total_amount=400,
                date="2026-11-15",
                category="Personal",
                paid_by="Kaviya",
                expense_type="personal",
                shared_among=["Kaviya"],
                split_type="equal",
            )
        )
        self.assertEqual(data["my_share"], 400.0)
        self.assertEqual(data["settlements"], [])

        dash = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash["cards"]["total_monthly_spending"], 400.0)
        self.assertEqual(dash["cards"]["total_personal_expenses"], 400.0)
        self.assertEqual(dash["cards"]["total_shared_expenses"], 0.0)

    def test_custom_amount_and_percentage_splits(self) -> None:
        calc_amt = compute_expense_breakdown(
            total_amount=1500,
            paid_by="Kaviya",
            expense_type="shared",
            shared_among=["Kaviya", "Vaishali", "Swathi"],
            split_type="custom_amount",
            custom_values={"Kaviya": 600, "Vaishali": 450, "Swathi": 450},
        )
        self.assertEqual(calc_amt.my_share, 600.0)
        self.assertEqual(sum(s.amount for s in calc_amt.settlements), 900.0)

        calc_pct = compute_expense_breakdown(
            total_amount=1000,
            paid_by="Swathi",
            expense_type="shared",
            shared_among=["Kaviya", "Vaishali", "Swathi"],
            split_type="custom_percentage",
            custom_values={"Kaviya": 40, "Vaishali": 30, "Swathi": 30},
        )
        self.assertEqual(calc_pct.my_share, 400.0)
        self.assertEqual(len(calc_pct.settlements), 1)
        self.assertEqual(calc_pct.settlements[0].other_member, "Swathi")
        self.assertEqual(calc_pct.settlements[0].amount, 400.0)

    def test_settlement_mark_paid_does_not_change_original_expense(self) -> None:
        exp = api_routes.api_create_expense(
            ExpenseCreate(
                name="Electricity",
                total_amount=2000,
                date="2026-11-12",
                category="Electricity",
                paid_by="Vaishali",
                expense_type="shared",
                shared_among=ALL_FOUR,
                split_type="equal",
            )
        )
        settlement_id = exp["settlements"][0]["id"]

        patch = api_routes.api_update_settlement(
            settlement_id,
            SettlementAction(status="paid", payment_date="2026-11-20"),
        )
        self.assertEqual(patch["status"], "paid")
        self.assertEqual(patch["payment_date"], "2026-11-20")

        dash = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash["cards"]["pending_amount_to_pay"], 0.0)
        # Original expense & Kaviya's share remain unchanged
        self.assertEqual(dash["cards"]["total_monthly_spending"], 500.0)
        self.assertEqual(dash["cards"]["total_shared_expenses"], 500.0)

    def test_edit_and_delete_expense_updates_balances(self) -> None:
        exp = api_routes.api_create_expense(
            ExpenseCreate(
                name="Water",
                total_amount=800,
                date="2026-11-05",
                category="Water",
                paid_by="Elakiya",
                expense_type="shared",
                shared_among=ALL_FOUR,
                split_type="equal",
            )
        )

        updated = api_routes.api_update_expense(
            exp["id"],
            ExpenseUpdate(
                name="Water & Gas",
                total_amount=1200,
                date="2026-11-05",
                category="Water",
                paid_by="Elakiya",
                expense_type="shared",
                shared_among=ALL_FOUR,
                split_type="equal",
            ),
        )
        self.assertEqual(updated["my_share"], 300.0)

        dash = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash["cards"]["pending_amount_to_pay"], 300.0)

        del_res = api_routes.api_delete_expense(exp["id"])
        self.assertTrue(del_res["deleted"])

        dash_after = api_routes.api_dashboard(year="2026", month="11")
        self.assertEqual(dash_after["cards"]["total_monthly_spending"], 0.0)
        self.assertEqual(dash_after["cards"]["pending_amount_to_pay"], 0.0)

    def test_analytics_and_exports(self) -> None:
        # No sample data any more — add a few of Kaviya's own entries first.
        for name, amt, cat in [("House Rent - November", 16000, "Rent"), ("Groceries", 2400, "Groceries"), ("Wi-Fi", 1000, "Internet")]:
            api_routes.api_create_expense(
                ExpenseCreate(name=name, total_amount=amt, date="2026-11-05", category=cat,
                              paid_by="Kaviya", expense_type="shared", shared_among=ALL_FOUR)
            )
        ana = api_routes.api_analytics(year="2026", month="11")
        self.assertGreater(ana["total_spending"], 0)
        self.assertEqual(ana["highest_category"]["category"], "Rent")
        self.assertIsNotNone(ana["lowest_category"])
        self.assertEqual(len(ana["monthly_series"]), 12)

        csv_res = api_routes.api_export_csv(
            year="2026", month="11", category=None, paid_by=None, expense_type=None, search=None
        )
        self.assertIn("House Rent - November", csv_res.body.decode("utf-8"))

        xlsx_res = api_routes.api_export_xlsx(
            year="2026", month="11", category=None, paid_by=None, expense_type=None, search=None
        )
        wb = load_workbook(io.BytesIO(xlsx_res.body))
        self.assertIn("My Expense History", wb.sheetnames)
        self.assertIn("My Settlements", wb.sheetnames)


    def test_starts_empty_with_no_default_budget(self) -> None:
        s = api_routes.api_get_settings()
        self.assertIsNone(s["monthly_budget"])
        self.assertEqual(s["primary_user"], "Kaviya")
        self.assertEqual(api_routes.api_list_expenses(year=None, month=None, category=None, paid_by=None,
                                                      expense_type=None, search=None)["items"], [])
        self.assertEqual(api_routes.api_list_income()["items"], [])
        self.assertEqual(api_routes.api_list_savings()["items"], [])
        dash = api_routes.api_dashboard(year="2026", month="12")
        self.assertIsNone(dash["monthly_budget"])
        self.assertEqual(dash["cards"]["total_monthly_spending"], 0.0)

    def test_budget_set_and_clear(self) -> None:
        api_routes.api_update_settings(SettingsUpdate(monthly_budget=15000))
        self.assertEqual(api_routes.api_get_settings()["monthly_budget"], 15000.0)
        api_routes.api_update_settings(SettingsUpdate(monthly_budget=None))
        self.assertIsNone(api_routes.api_get_settings()["monthly_budget"])
        # Saving only members must not touch the budget
        api_routes.api_update_settings(SettingsUpdate(monthly_budget=9000))
        api_routes.api_update_settings(SettingsUpdate(default_shared_among=["Kaviya", "Elakiya"]))
        self.assertEqual(api_routes.api_get_settings()["monthly_budget"], 9000.0)

    def test_personal_expense_must_be_paid_by_kaviya(self) -> None:
        with self.assertRaises(ValueError):
            compute_expense_breakdown(
                total_amount=100, paid_by="Swathi", expense_type="personal",
                shared_among=["Swathi"], split_type="equal", custom_values={},
            )

    def test_month_wise_savings(self) -> None:
        api_routes.api_create_income(IncomeCreate(amount=30000, date="2027-01-01"))
        api_routes.api_create_savings(SavingsCreate(amount=7000, date="2027-01-25"))
        api_routes.api_create_savings(SavingsCreate(amount=10000, date="2027-02-25"))
        api_routes.api_create_savings(SavingsCreate(amount=20000, date="2027-03-25"))
        api_routes.api_create_savings(SavingsCreate(amount=2000, date="2027-03-28", kind="withdraw"))

        self.assertEqual([x["amount"] for x in api_routes.api_list_savings(year="2027", month="01")["items"]], [7000.0])
        self.assertEqual([x["amount"] for x in api_routes.api_list_savings(year="2027", month="02")["items"]], [10000.0])
        mar = api_routes.api_list_savings(year="2027", month="03")["items"]
        self.assertEqual(sorted((x["kind"], x["amount"]) for x in mar), [("deposit", 20000.0), ("withdraw", 2000.0)])
        all_items = api_routes.api_list_savings()["items"]
        total = sum(x["amount"] if x["kind"] == "deposit" else -x["amount"] for x in all_items)
        self.assertEqual(total, 35000.0)
        self.assertEqual(len(api_routes.api_list_income(year="2027", month="01")["items"]), 1)

        self.assertTrue(api_routes.api_delete_savings(mar[0]["id"])["deleted"])
        self.assertEqual(len(api_routes.api_list_savings(year="2027", month="03")["items"]), 1)

    def test_clear_all_removes_income_and_savings(self) -> None:
        api_routes.api_update_settings(SettingsUpdate(monthly_budget=12000))
        api_routes.api_create_income(IncomeCreate(amount=100, date="2026-12-01"))
        api_routes.api_create_savings(SavingsCreate(amount=50, date="2026-12-02"))
        api_routes.api_clear_data()
        self.assertEqual(api_routes.api_list_income()["items"], [])
        self.assertEqual(api_routes.api_list_savings()["items"], [])
        self.assertEqual(api_routes.api_get_settings()["monthly_budget"], 12000.0)


if __name__ == "__main__":
    unittest.main()
