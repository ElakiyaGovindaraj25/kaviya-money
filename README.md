# My Expense Tracker — Kaviya 🌸

Swathi's **My Expense Tracker**, unchanged in look and features, set up for **Kaviya** (roommates: Elakiya, Vaishali, Swathi), with one addition: **My Savings**.

## What changed from the original
| Change | Detail |
|---|---|
| Primary user | Kaviya (personal expenses, "My share" and settlements are from Kaviya's side) |
| **My Savings** (new menu) | Add income (salary) and savings. Shows for any month: Income − My spending = Balance → Saved, and whether it **tallies**. Month-wise table (Jan ₹7,000, Feb ₹10,000 …) with running total, grand total, and a chart. |
| No default values | Monthly budget is empty until Kaviya sets it. No sample data is loaded, and the "Restore sample data" button is removed. |
| Clear all data | Also clears income and savings. Settings stay. |
| iPhone 15 | Safe areas for the notch/home bar, 16px fields (no zoom on tap), tap-to-see chart values, Add-to-Home-Screen icon. |
| Supabase keys | No keys in code: Vercel env vars `SUPABASE_URL`, `SUPABASE_KEY` (or `static/config.js` for GitHub Pages). |
| vercel.json | Minimal — Vercel auto-detects the FastAPI app in `app/main.py`. |

Kept as is: dashboard, add expense & split maths, history, CSV/Excel export, settlements, analytics, categories.

## Savings maths
- **My spending** for a month = Kaviya's share of every expense that month (same number as the dashboard's "My Total Monthly Spending").
- **Balance** = income − my spending.
- **Saved** = amounts added to savings − amounts taken out.
- **Not saved** = balance − saved. ₹0 means the month tallies.
- **Total saved** = all months added together.

## Setup
1. Supabase → SQL Editor → run `supabase/schema.sql` (only for a new project).
2. Vercel → Environment Variables: `SUPABASE_URL`, `SUPABASE_KEY` (publishable / anon key).
3. Push to GitHub → Vercel redeploys. Check `/api/health` shows `"user": "Kaviya"`.
4. iPhone: open the link in Safari → Share → Add to Home Screen.

## Run locally / tests
```bash
pip install -r requirements.txt
MY_EXPENSE_DB_PATH=./data/local.db uvicorn app.main:app --reload   # local SQLite, never touches Supabase
python -m unittest discover -s tests -v
```
