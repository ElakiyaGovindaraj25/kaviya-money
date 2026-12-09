from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from app import main as api_routes
from app.calculations import compute_expense_breakdown
from app.database import init_db
from app.models import (
    AlertNotify,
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
        init_db(self.db_path)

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

    def test_personal_expense_must_be_paid_by_kaviya(self) -> None:
        with self.assertRaises(ValueError):
            compute_expense_breakdown(
                total_amount=100,
                paid_by="Swathi",
                expense_type="personal",
                shared_among=["Swathi"],
                split_type="equal",
                custom_values={},
            )

    def test_no_money_defaults_until_kaviya_sets_them(self) -> None:
        s = api_routes.api_get_settings()
        for key in ("monthly_budget", "shared_limit", "savings_target", "savings_goal",
                    "low_balance_alert", "opening_balance"):
            self.assertIsNone(s[key], key)
        self.assertEqual(s["category_limits"], {})
        self.assertFalse(s["email_alerts_enabled"])
        self.assertEqual(s["primary_user"], "Kaviya")

        dash = api_routes.api_dashboard(year="2026", month="12")
        self.assertIsNone(dash["monthly_budget"])

    def test_settings_set_and_clear(self) -> None:
        api_routes.api_update_settings(
            SettingsUpdate(shared_limit=2000, category_limits={"Food": 1500, "Gas": 0},
                           savings_goal=200000, opening_balance=1000, opening_balance_date="2026-12-01")
        )
        s = api_routes.api_get_settings()
        self.assertEqual(s["shared_limit"], 2000.0)
        self.assertEqual(s["category_limits"], {"Food": 1500.0})
        self.assertEqual(s["savings_goal"], 200000.0)
        self.assertEqual(s["opening_balance"], 1000.0)

        # Sending null switches a limit off again; untouched fields stay as they were
        api_routes.api_update_settings(SettingsUpdate(shared_limit=None))
        s = api_routes.api_get_settings()
        self.assertIsNone(s["shared_limit"])
        self.assertEqual(s["savings_goal"], 200000.0)

    def test_income_and_savings_by_month(self) -> None:
        api_routes.api_create_income(IncomeCreate(amount=30000, date="2027-01-01"))
        api_routes.api_create_savings(SavingsCreate(amount=5000, date="2027-01-02"))
        api_routes.api_create_savings(SavingsCreate(amount=7000, date="2027-02-02"))
        api_routes.api_create_savings(SavingsCreate(amount=1000, date="2027-02-20", kind="withdraw"))

        jan = api_routes.api_list_savings(year="2027", month="01")["items"]
        self.assertEqual([x["amount"] for x in jan], [5000.0])
        feb = api_routes.api_list_savings(year="2027", month="02")["items"]
        self.assertEqual(sorted((x["kind"], x["amount"]) for x in feb), [("deposit", 7000.0), ("withdraw", 1000.0)])
        self.assertEqual(len(api_routes.api_list_income()["items"]), 1)

        sid = feb[0]["id"]
        self.assertTrue(api_routes.api_delete_savings(sid)["deleted"])
        self.assertEqual(len(api_routes.api_list_savings(year="2027", month="02")["items"]), 1)

    def test_alert_logged_once_without_email(self) -> None:
        alert = AlertNotify(key="2026-12:shared:50", level="info", title="Half used", message="₹1,000 left")
        res = api_routes.api_alert_notify(alert)
        self.assertFalse(res["sent"])
        log = api_routes.api_alert_log()["items"]
        self.assertEqual(len(log), 1)
        api_routes.api_alert_notify(alert)
        self.assertEqual(len(api_routes.api_alert_log()["items"]), 1)

    def test_alert_email_sent_once_when_enabled(self) -> None:
        from unittest import mock

        sent = []

        class FakeSMTP:
            def __init__(self, *a, **k): pass
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def starttls(self, **k): pass
            def login(self, u, p): pass
            def send_message(self, msg): sent.append(msg)

        api_routes.api_update_settings(SettingsUpdate(email_alerts_enabled=True, alert_email="kaviya@example.com"))
        env = {"SMTP_HOST": "smtp.example.com", "SMTP_USER": "bot@example.com", "SMTP_PASSWORD": "x"}
        alert = AlertNotify(key="2026-12:shared:80", level="warn", title="Only ₹400 left", message="Slow down")
        with mock.patch.dict(os.environ, env), mock.patch("smtplib.SMTP", FakeSMTP):
            first = api_routes.api_alert_notify(alert)
            second = api_routes.api_alert_notify(alert)
        self.assertTrue(first["sent"])
        self.assertTrue(second.get("already_sent"))
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0]["To"], "kaviya@example.com")
        self.assertIn("Only ₹400 left", sent[0]["Subject"])

    def test_clear_all_data_keeps_settings(self) -> None:
        api_routes.api_update_settings(SettingsUpdate(monthly_budget=12000))
        api_routes.api_create_income(IncomeCreate(amount=100, date="2026-12-01"))
        api_routes.api_clear_data()
        self.assertEqual(api_routes.api_list_income()["items"], [])
        self.assertEqual(api_routes.api_get_settings()["monthly_budget"], 12000.0)


if __name__ == "__main__":
    unittest.main()
