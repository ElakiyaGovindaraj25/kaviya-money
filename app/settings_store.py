"""Shared helpers to turn the key/value `settings` table into Kaviya's preferences.

Both the SQLite repository and the Supabase backend use these, so a value is read
and written the same way everywhere. Money settings are never given a default:
a missing key means "not set yet" and is returned as None.
"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Tuple

from .models import HOUSE_MEMBERS, MONEY_SETTING_KEYS, PRIMARY_USER, SettingsUpdate

BOOL_KEYS = ["shared_limit_excludes_rent", "email_alerts_enabled"]
TEXT_KEYS = ["opening_balance_date", "alert_email"]


def _num_or_none(raw: Any) -> Any:
    if raw is None or raw == "" or raw == "null":
        return None
    try:
        val = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        val = raw
    try:
        return round(float(val), 2) if val is not None else None
    except (TypeError, ValueError):
        return None


def _json_or(raw: Any, fallback: Any) -> Any:
    if raw is None or raw == "":
        return fallback
    if not isinstance(raw, str):
        return raw
    try:
        return json.loads(raw)
    except ValueError:
        return fallback


def parse_settings(settings_map: Dict[str, Any], categories: List[Dict[str, Any]]) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "primary_user": PRIMARY_USER,
        "members": HOUSE_MEMBERS,
        "default_shared_among": _json_or(settings_map.get("default_shared_among"), list(HOUSE_MEMBERS)),
        "category_limits": _json_or(settings_map.get("category_limits"), {}) or {},
        "categories": categories,
    }
    for key in MONEY_SETTING_KEYS:
        out[key] = _num_or_none(settings_map.get(key))
    for key in BOOL_KEYS:
        out[key] = bool(_json_or(settings_map.get(key), False))
    for key in TEXT_KEYS:
        val = _json_or(settings_map.get(key), None)
        out[key] = val if isinstance(val, str) and val else None
    return out


def updates_to_rows(payload: SettingsUpdate) -> Tuple[List[Tuple[str, str]], List[str]]:
    """Return (rows to upsert, keys to delete) for only the fields that were sent."""
    sent = payload.model_dump(exclude_unset=True)
    upserts: List[Tuple[str, str]] = []
    deletes: List[str] = []
    for key, val in sent.items():
        if val is None:
            if key == "default_shared_among":
                continue
            deletes.append(key)
        else:
            upserts.append((key, json.dumps(val)))
    return upserts, deletes
