from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from .models import DEFAULT_CATEGORIES, HOUSE_MEMBERS

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "my_expense_tracker.db"


def get_db_path() -> Path:
    override = os.environ.get("MY_EXPENSE_DB_PATH")
    if override:
        return Path(override)
    return DEFAULT_DB_PATH


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db(db_path: Path | None = None) -> None:
    """Create tables for local (SQLite) mode. No sample data and no money
    defaults are inserted: Kaviya sets every amount herself in the app."""
    conn = get_connection(db_path)
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS expenses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                total_amount REAL NOT NULL,
                date TEXT NOT NULL,
                category TEXT NOT NULL,
                paid_by TEXT NOT NULL,
                expense_type TEXT NOT NULL CHECK (expense_type IN ('shared', 'personal')),
                split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'custom_amount', 'custom_percentage')),
                shared_among TEXT NOT NULL,
                split_details TEXT NOT NULL,
                my_share REAL NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settlements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                expense_id INTEGER NOT NULL,
                direction TEXT NOT NULL CHECK (direction IN ('payable', 'receivable')),
                other_member TEXT NOT NULL,
                amount REAL NOT NULL,
                status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'received')),
                payment_date TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                is_default INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS income (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount REAL NOT NULL CHECK (amount > 0),
                date TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'Salary',
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS savings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount REAL NOT NULL CHECK (amount > 0),
                date TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw')),
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS alert_log (
                key TEXT PRIMARY KEY,
                level TEXT NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                emailed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
            CREATE INDEX IF NOT EXISTS idx_settlements_expense_id ON settlements(expense_id);
            CREATE INDEX IF NOT EXISTS idx_income_date ON income(date);
            CREATE INDEX IF NOT EXISTS idx_savings_date ON savings(date);
            """
        )

        for cat in DEFAULT_CATEGORIES:
            conn.execute(
                "INSERT OR IGNORE INTO categories (name, is_default) VALUES (?, 1)",
                (cat,),
            )

        # Only a non-money preference gets a starting value: who usually shares a bill.
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('default_shared_among', ?)",
            (json.dumps(HOUSE_MEMBERS),),
        )
        conn.commit()
    finally:
        conn.close()
