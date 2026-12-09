# Kaviya's Money Tracker 🌸

A personal expense, bank-balance and savings tracker for **Kaviya**, sharing a rented house with **Elakiya**, **Vaishali** and **Swathi**. It is built on the original *My_Expense* app (same pastel theme, same screens), with these additions:

| Added | What it does |
|---|---|
| **Bank & Income** | Kaviya enters her bank balance once, then adds salary / other income. The app keeps "Available in bank account" up to date. |
| **Savings, month by month** | She types every amount she saves (or takes out). The app shows January, February… with running total, a chart, monthly target and a big goal. Nothing is moved to savings automatically. |
| **Her own limits** | Total monthly budget, shared-expense limit (option to leave Rent out), per-category limits (e.g. Food), low-balance warning, savings target and savings goal. **All start empty** — no default amounts. |
| **Alerts** | At 50%, 80% and 100% of any limit, a low bank balance, or the savings target due/done: pop-up in the app, red badge, Alerts screen, and optional **email** (each alert emailed once). |
| **Savings coach** | Dashboard tips from her own numbers: savings rate, target progress, streak, goal date, biggest category, no-spend days, safe-to-spend per day. |
| **iPhone 15** | Bottom tab bar, safe areas for the Dynamic Island and home bar, 16px inputs (no zoom on tap), bottom-sheet pop-ups, tap-to-see chart values, "Add to Home Screen" icon. |
| **Removed** | CSV/Excel downloads and the hard-coded sample data. |

## Project structure

```
My_Expense/
├── api/index.py               # Vercel entry → FastAPI app
├── app/
│   ├── main.py                # API routes (expenses, settlements, income, savings, alerts, settings)
│   ├── models.py              # Kaviya = primary user, request models
│   ├── calculations.py        # Exact-paise split maths
│   ├── repository.py          # SQLite (local) or Supabase, chosen automatically
│   ├── supabase_backend.py    # Supabase REST calls (reads SUPABASE_URL / SUPABASE_KEY env vars)
│   ├── settings_store.py      # Settings read/write — "not set" stays empty
│   ├── notifier.py            # Email alerts over SMTP
│   └── database.py            # SQLite tables for local runs
├── static/                    # The web app (works on Vercel and GitHub Pages)
│   ├── index.html  app.js  charts.js  styles.css
│   ├── supabase_store.js      # Direct Supabase mode (GitHub Pages, no Python)
│   ├── config.js              # Supabase URL + key for direct mode
│   ├── manifest.webmanifest   icons/
├── supabase/schema.sql        # Run once in Supabase SQL Editor
├── tests/test_app.py
├── .env.example  vercel.json  requirements.txt  render.yaml  Procfile
```

## Setup (about 15 minutes)

### 1. Supabase — the database
1. Create a **new** project at [supabase.com](https://supabase.com) (use Kaviya's own project, not someone else's).
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **publishable / anon** key.

### 2. Vercel — the app + email alerts
1. Push this folder to a GitHub repo and import it in [vercel.com](https://vercel.com).
2. **Settings → Environment Variables** — add (see `.env.example`):
   - `SUPABASE_URL`, `SUPABASE_KEY`
   - For email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, optional `SMTP_FROM`
3. Redeploy. Open `https://<your-app>.vercel.app/api/health` — it should say `"user": "Kaviya"`.

**Gmail as the sender:** Google Account → Security → turn on 2-Step Verification → **App passwords** → create one → use it as `SMTP_PASSWORD` (`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`).

### 3. In the app (Kaviya does this)
1. Dashboard → **Step 1**: type the bank balance and date → **Save balance**.
2. **Settings**: fill only what she wants — budget, shared limit, category limits, savings target, goal, low-balance warning, alert email → turn on **Email me** → **Save my settings** → **Send a test email**.
3. When salary comes: **Add salary / income**. Type a savings amount only if she wants to move some now.

### 4. iPhone 15
1. Open the Vercel link in **Safari** (in WhatsApp: long-press the link → **Copy** → paste in Safari).
2. **Share ↑ → Add to Home Screen → Add**.
3. Open it from the new icon. Data lives in Supabase, so it is safe even if Safari history is cleared, and it is the same on any phone or laptop.

### Optional: GitHub Pages (no Python)
The workflow in `.github/workflows/pages.yml` publishes `static/`. In that mode the app talks to Supabase directly, so put the URL and key in `static/config.js`. Everything works except **email** (needs the Vercel API); in-app alerts still work.

## How the numbers work
- **Available in bank** = opening balance + income − moved to savings + taken back from savings − bills Kaviya paid herself (full bill) + roommates who paid her back − what she paid roommates (only entries on or after the opening-balance date).
- **My spending** = Kaviya's share only (personal items + her part of shared bills).
- **Alerts** use her share for the month. Each alert has a key like `2026-12:shared:80`, so it is emailed once per month.

## Run locally
```bash
pip install -r requirements.txt
MY_EXPENSE_DB_PATH=./data/local.db uvicorn app.main:app --reload     # SQLite, no Supabase needed
python -m unittest discover -s tests -v
```

## Privacy note
Like the original app, the browser uses the Supabase **publishable** key, and `schema.sql` allows anyone with that key to read and write these tables. Keep the app link and key private. For stronger privacy, add Supabase Auth and change the policies to per-user rows.
