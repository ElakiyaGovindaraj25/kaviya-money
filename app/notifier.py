"""Email alerts for Kaviya, sent through any SMTP account (for example Gmail with an App Password).

Set these environment variables in Vercel (never put them in the code):
    SMTP_HOST      e.g. smtp.gmail.com
    SMTP_PORT      e.g. 587
    SMTP_USER      the sending email address
    SMTP_PASSWORD  the App Password for that address
    SMTP_FROM      optional "Kaviya's Money <you@gmail.com>"

The email address that receives alerts is chosen in the app (Settings → Email alerts).
"""
from __future__ import annotations

import os
import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from typing import Optional, Tuple

LEVEL_COLORS = {
    "danger": "#e11d48",
    "warn": "#d97706",
    "info": "#db2777",
    "good": "#059669",
}


def smtp_configured() -> bool:
    return all(os.environ.get(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"))


def send_alert_email(to_addr: str, level: str, title: str, message: str) -> Tuple[bool, Optional[str]]:
    """Send one alert. Returns (sent, error_message)."""
    if not smtp_configured():
        return False, "Email is not set up on the server yet (SMTP_HOST, SMTP_USER, SMTP_PASSWORD)."
    if not to_addr:
        return False, "No alert email address saved in Settings."

    host = os.environ["SMTP_HOST"]
    port = int(os.environ.get("SMTP_PORT", "587"))
    user = os.environ["SMTP_USER"]
    password = os.environ["SMTP_PASSWORD"]
    sender = os.environ.get("SMTP_FROM") or user
    color = LEVEL_COLORS.get(level, "#db2777")

    msg = EmailMessage()
    msg["Subject"] = f"Kaviya's Money: {title}"
    msg["From"] = sender
    msg["To"] = to_addr
    msg.set_content(f"{title}\n\n{message}\n\nOpen your expense tracker to see the details.")
    msg.add_alternative(
        f"""<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;padding:20px;
               border:1px solid #f3dfeb;border-radius:18px;background:#fff8fb;color:#3a2636">
              <div style="font-size:13px;color:#8a6c80">Kaviya's Money Tracker</div>
              <h2 style="margin:8px 0 10px;color:{color};font-size:20px">{escape(title)}</h2>
              <p style="font-size:15px;line-height:1.5;margin:0 0 14px">{escape(message)}</p>
              <p style="font-size:13px;color:#8a6c80;margin:0">Open the app to see your limits and savings.</p>
            </div>""",
        subtype="html",
    )

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=15) as s:
                s.login(user, password)
                s.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=15) as s:
                s.starttls(context=ssl.create_default_context())
                s.login(user, password)
                s.send_message(msg)
        return True, None
    except Exception as exc:  # noqa: BLE001 — report any SMTP failure back to the app
        return False, f"Email failed: {exc}"
