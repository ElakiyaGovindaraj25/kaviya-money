(() => {
  // Kaviya's own Supabase project — fill these in static/config.js (never use someone else's project).
  const CONFIG = window.APP_CONFIG || {};
  const SUPABASE_URL = String(CONFIG.SUPABASE_URL || "").replace(/\/$/, "");
  const SUPABASE_KEY = String(CONFIG.SUPABASE_KEY || "");

  const PRIMARY_USER = "Kaviya";
  const HOUSE_MEMBERS = ["Kaviya", "Elakiya", "Vaishali", "Swathi"];
  const MONEY_KEYS = ["monthly_budget", "shared_limit", "savings_target", "savings_goal", "low_balance_alert", "opening_balance"];
  const DEFAULT_CATEGORIES = [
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
  ];
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function toPaise(v) {
    return Math.round(Number(v) * 100);
  }
  function fromPaise(p) {
    return Math.round(p) / 100;
  }
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function sbFetch(path, options = {}) {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      throw new Error("Supabase is not connected yet. Add your project URL and key in static/config.js.");
    }
    const headers = {
      apikey: SUPABASE_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers,
    });
    if (!res.ok) {
      let msg = `Supabase error (${res.status})`;
      try {
        const err = await res.json();
        msg = err.message || err.hint || err.details || msg;
      } catch (_) {}
      throw new Error(msg);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  function computeBreakdown({ total_amount, paid_by, expense_type, shared_among, split_type, custom_values }) {
    const totalPaise = toPaise(total_amount);
    if (totalPaise <= 0) throw new Error("Amount must be greater than ₹0.");
    if (!HOUSE_MEMBERS.includes(paid_by)) throw new Error("Invalid payer.");

    if (expense_type === "personal") {
      const amt = fromPaise(totalPaise);
      return {
        paid_by: PRIMARY_USER,
        expense_type: "personal",
        split_type: "equal",
        shared_among: [PRIMARY_USER],
        split_details: { [PRIMARY_USER]: { amount: amt, percentage: 100 } },
        my_share: amt,
        settlements: [],
      };
    }

    const members = HOUSE_MEMBERS.filter((m) => (shared_among || []).includes(m));
    if (!members.length) throw new Error("Select at least one member in Shared Among.");

    const memberPaise = {};
    const memberPct = {};

    if (split_type === "equal") {
      const base = Math.floor(totalPaise / members.length);
      const rem = totalPaise % members.length;
      members.forEach((m, idx) => {
        const p = base + (idx < rem ? 1 : 0);
        memberPaise[m] = p;
        memberPct[m] = Math.round((p / totalPaise) * 10000) / 100;
      });
    } else if (split_type === "custom_amount") {
      let sum = 0;
      members.forEach((m) => {
        const val = Number((custom_values || {})[m] || 0);
        if (val < 0) throw new Error(`Amount for ${m} cannot be negative.`);
        memberPaise[m] = toPaise(val);
        sum += memberPaise[m];
      });
      const diff = totalPaise - sum;
      if (Math.abs(diff) > 2) {
        throw new Error(`Custom amounts must sum to ₹${fromPaise(totalPaise).toFixed(2)}.`);
      }
      if (diff !== 0) {
        const top = members.reduce((a, b) => (memberPaise[a] >= memberPaise[b] ? a : b));
        memberPaise[top] += diff;
      }
      members.forEach((m) => {
        memberPct[m] = Math.round((memberPaise[m] / totalPaise) * 10000) / 100;
      });
    } else if (split_type === "custom_percentage") {
      let sumPct = 0;
      const pcts = {};
      members.forEach((m) => {
        const pct = Number((custom_values || {})[m] || 0);
        if (pct < 0 || pct > 100) throw new Error(`Percentage for ${m} must be 0–100%.`);
        pcts[m] = pct;
        sumPct += pct;
      });
      if (Math.abs(sumPct - 100) > 0.05) {
        throw new Error(`Percentages must sum to 100% (currently ${sumPct.toFixed(2)}%).`);
      }
      let alloc = 0;
      const rems = members.map((m) => {
        const raw = (totalPaise * pcts[m]) / sumPct;
        const fl = Math.floor(raw);
        alloc += fl;
        return { m, fl, rem: raw - fl };
      });
      const left = totalPaise - alloc;
      const ranked = [...rems].sort((a, b) => b.rem - a.rem);
      const bonus = {};
      ranked.forEach((r, idx) => (bonus[r.m] = idx < left ? 1 : 0));
      rems.forEach((r) => {
        memberPaise[r.m] = r.fl + bonus[r.m];
        memberPct[r.m] = Math.round(pcts[r.m] * 100) / 100;
      });
    }

    const split_details = {};
    members.forEach((m) => {
      split_details[m] = { amount: fromPaise(memberPaise[m]), percentage: memberPct[m] };
    });

    const my_share = fromPaise(memberPaise[PRIMARY_USER] || 0);
    const settlements = [];
    if (paid_by === PRIMARY_USER) {
      members.forEach((m) => {
        if (m !== PRIMARY_USER && memberPaise[m] > 0) {
          settlements.push({ direction: "receivable", other_member: m, amount: fromPaise(memberPaise[m]) });
        }
      });
    } else if ((memberPaise[PRIMARY_USER] || 0) > 0) {
      settlements.push({ direction: "payable", other_member: paid_by, amount: my_share });
    }

    return { paid_by, expense_type: "shared", split_type, shared_among: members, split_details, my_share, settlements };
  }

  function deriveStatus(exp, settles) {
    if (exp.expense_type === "personal") return "Personal";
    if (exp.paid_by === PRIMARY_USER) {
      if (!settles.length) return "Settled";
      if (settles.every((s) => s.status === "received")) return "All Received";
      if (settles.some((s) => s.status === "received")) return "Partially Received";
      return "Owed to Me";
    }
    if (Number(exp.my_share) <= 0) return "Not Involved";
    return settles.length && settles.every((s) => s.status === "paid") ? "Paid" : "Pending Pay";
  }

  function matchesDate(dateStr, year, month) {
    if (year && year !== "all" && dateStr.slice(0, 4) !== year) return false;
    if (month && month !== "all" && dateStr.slice(5, 7) !== month.padStart(2, "0")) return false;
    return true;
  }

  function getPeriods(expenses) {
    const ymSet = new Set(expenses.map((e) => e.date.slice(0, 7)));
    const months = Array.from(ymSet).sort().reverse();
    const yearSet = new Set(months.map((m) => m.slice(0, 4)));
    const curYm = todayISO().slice(0, 7);
    yearSet.add(curYm.slice(0, 4));
    const years = Array.from(yearSet).sort().reverse();
    const latest = months[0] || curYm;
    return { months, years, default_year: latest.slice(0, 4), default_month: latest.slice(5, 7) };
  }

  function normalizeExpense(e, settlementsByExpId) {
    const settles = (settlementsByExpId[e.id] || []).map((s) => ({
      ...s,
      amount: Number(s.amount),
    }));
    const normalized = {
      ...e,
      total_amount: Number(e.total_amount),
      my_share: Number(e.my_share),
      shared_among: Array.isArray(e.shared_among) ? e.shared_among : [],
      split_details: e.split_details || {},
      notes: e.notes || "",
    };
    return {
      ...normalized,
      my_payment_status: deriveStatus(normalized, settles),
      settlements: settles,
    };
  }

  async function fetchAllCore() {
    const [expenses, settlements] = await Promise.all([
      sbFetch("expenses?select=*&order=date.desc,id.desc"),
      sbFetch("settlements?select=*&order=id.asc"),
    ]);
    const byExp = {};
    (settlements || []).forEach((s) => {
      if (!byExp[s.expense_id]) byExp[s.expense_id] = [];
      byExp[s.expense_id].push({ ...s, amount: Number(s.amount) });
    });
    return {
      expenses: (expenses || []).map((e) => normalizeExpense(e, byExp)),
      settlements: (settlements || []).map((s) => ({ ...s, amount: Number(s.amount) })),
    };
  }

  function filterExpenses(expenses, params) {
    return expenses.filter((e) => {
      if (!matchesDate(e.date, params.get("year"), params.get("month"))) return false;
      const cat = params.get("category");
      if (cat && cat !== "all" && e.category !== cat) return false;
      const pb = params.get("paid_by");
      if (pb && pb !== "all" && e.paid_by !== pb) return false;
      const et = params.get("expense_type");
      if (et && et !== "all" && e.expense_type !== et) return false;
      const q = (params.get("search") || "").trim().toLowerCase();
      if (q && !`${e.name} ${e.category} ${e.notes}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function parseSettings(rows, categories) {
    const map = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
    const parse = (v, fb) => {
      if (v === undefined || v === null || v === "") return fb;
      try {
        return JSON.parse(v);
      } catch (_) {
        return v;
      }
    };
    const out = {
      primary_user: PRIMARY_USER,
      members: HOUSE_MEMBERS,
      default_shared_among: parse(map.default_shared_among, [...HOUSE_MEMBERS]),
      category_limits: parse(map.category_limits, {}) || {},
      shared_limit_excludes_rent: !!parse(map.shared_limit_excludes_rent, false),
      email_alerts_enabled: !!parse(map.email_alerts_enabled, false),
      opening_balance_date: parse(map.opening_balance_date, null),
      alert_email: parse(map.alert_email, null),
      categories: categories || [],
    };
    MONEY_KEYS.forEach((k) => {
      const v = parse(map[k], null);
      out[k] = v === null || v === "" || isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100;
    });
    return out;
  }

  function dateRange(params) {
    const y = params.get("year");
    const m = params.get("month");
    if (y && y !== "all" && m && m !== "all") {
      const yi = Number(y);
      const mi = Number(m);
      const ny = mi === 12 ? yi + 1 : yi;
      const nm = mi === 12 ? 1 : mi + 1;
      return `&date=gte.${yi}-${String(mi).padStart(2, "0")}-01&date=lt.${ny}-${String(nm).padStart(2, "0")}-01`;
    }
    if (y && y !== "all") return `&date=gte.${y}-01-01&date=lt.${Number(y) + 1}-01-01`;
    return "";
  }

  async function request(url, options = {}) {
    const parsed = new URL(url, window.location.href);
    const path = parsed.pathname;
    const params = parsed.searchParams;
    const method = (options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : null;

    if (path === "/api/dashboard" && method === "GET") {
      const [{ expenses, settlements }, settingsRows] = await Promise.all([
        fetchAllCore(),
        sbFetch("settings?select=*"),
      ]);
      const periods = getPeriods(expenses);
      const selYear = params.get("year") || periods.default_year;
      const selMonth = params.get("month") || periods.default_month;
      const expFiltered = expenses.filter((e) => matchesDate(e.date, selYear, selMonth));

      let totalShared = 0;
      let totalPersonal = 0;
      const catTotals = {};
      expFiltered.forEach((e) => {
        if (e.expense_type === "shared") totalShared += e.my_share;
        else totalPersonal += e.my_share;
        if (e.my_share > 0) catTotals[e.category] = (catTotals[e.category] || 0) + e.my_share;
      });
      const totalSpending = totalShared + totalPersonal;

      const expMap = Object.fromEntries(expenses.map((e) => [e.id, e]));
      let periodPay = 0;
      let periodRec = 0;
      let overallPay = 0;
      let overallRec = 0;
      const pendingList = [];

      settlements.forEach((s) => {
        const exp = expMap[s.expense_id];
        if (!exp || s.status !== "pending") return;
        if (s.direction === "payable") overallPay += s.amount;
        else overallRec += s.amount;
        if (matchesDate(exp.date, selYear, selMonth)) {
          if (s.direction === "payable") periodPay += s.amount;
          else periodRec += s.amount;
        }
        pendingList.push({
          id: s.id,
          expense_id: s.expense_id,
          expense_name: exp.name,
          expense_date: exp.date,
          direction: s.direction,
          other_member: s.other_member,
          amount: s.amount,
          status: s.status,
        });
      });

      pendingList.sort((a, b) => (a.expense_date < b.expense_date ? 1 : -1));
      const catBreakdown = Object.entries(catTotals)
        .sort((a, b) => b[1] - a[1])
        .map(([category, amount]) => ({
          category,
          amount: Math.round(amount * 100) / 100,
          percentage: totalSpending > 0 ? Math.round((amount / totalSpending) * 1000) / 10 : 0,
        }));

      const monthly_budget = parseSettings(settingsRows, []).monthly_budget;

      return {
        filter: { year: selYear, month: selMonth },
        periods,
        cards: {
          total_monthly_spending: Math.round(totalSpending * 100) / 100,
          total_shared_expenses: Math.round(totalShared * 100) / 100,
          pending_amount_to_pay: Math.round(periodPay * 100) / 100,
          amount_others_owe_me: Math.round(periodRec * 100) / 100,
          total_personal_expenses: Math.round(totalPersonal * 100) / 100,
          overall_pending_to_pay: Math.round(overallPay * 100) / 100,
          overall_others_owe_me: Math.round(overallRec * 100) / 100,
        },
        monthly_budget,
        category_breakdown: catBreakdown,
        recent_expenses: expFiltered.slice(0, 6),
        pending_settlements: pendingList.slice(0, 6),
      };
    }

    if (path === "/api/expenses" && method === "GET") {
      const { expenses } = await fetchAllCore();
      return { items: filterExpenses(expenses, params) };
    }

    if (path === "/api/expenses" && method === "POST") {
      const comp = computeBreakdown(body);
      await sbFetch("categories?on_conflict=name", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ name: body.category, is_default: false }),
      });
      const [inserted] = await sbFetch("expenses", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          name: body.name,
          total_amount: Math.round(body.total_amount * 100) / 100,
          date: body.date,
          category: body.category,
          paid_by: comp.paid_by,
          expense_type: comp.expense_type,
          split_type: comp.split_type,
          shared_among: comp.shared_among,
          split_details: comp.split_details,
          my_share: comp.my_share,
          notes: body.notes || "",
        }),
      });
      let createdSettles = [];
      if (comp.settlements.length) {
        createdSettles = await sbFetch("settlements", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(
            comp.settlements.map((s) => ({
              expense_id: inserted.id,
              direction: s.direction,
              other_member: s.other_member,
              amount: s.amount,
              status: "pending",
              payment_date: null,
            }))
          ),
        });
      }
      return normalizeExpense(inserted, { [inserted.id]: createdSettles });
    }

    if (path.startsWith("/api/expenses/") && method === "PUT") {
      const id = Number(path.split("/").pop());
      const comp = computeBreakdown(body);
      await sbFetch("categories?on_conflict=name", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ name: body.category, is_default: false }),
      });
      const oldSettles = await sbFetch(`settlements?expense_id=eq.${id}&select=*`);
      const [updated] = await sbFetch(`expenses?id=eq.${id}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          name: body.name,
          total_amount: Math.round(body.total_amount * 100) / 100,
          date: body.date,
          category: body.category,
          paid_by: comp.paid_by,
          expense_type: comp.expense_type,
          split_type: comp.split_type,
          shared_among: comp.shared_among,
          split_details: comp.split_details,
          my_share: comp.my_share,
          notes: body.notes || "",
          updated_at: new Date().toISOString(),
        }),
      });
      await sbFetch(`settlements?expense_id=eq.${id}`, { method: "DELETE" });
      let newSettles = [];
      if (comp.settlements.length) {
        newSettles = await sbFetch("settlements", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(
            comp.settlements.map((s) => {
              const prev = (oldSettles || []).find(
                (o) => o.direction === s.direction && o.other_member === s.other_member && Math.abs(Number(o.amount) - s.amount) < 0.01
              );
              return {
                expense_id: id,
                direction: s.direction,
                other_member: s.other_member,
                amount: s.amount,
                status: prev ? prev.status : "pending",
                payment_date: prev ? prev.payment_date : null,
              };
            })
          ),
        });
      }
      return normalizeExpense(updated, { [id]: newSettles });
    }

    if (path.startsWith("/api/expenses/") && method === "DELETE") {
      const id = Number(path.split("/").pop());
      await sbFetch(`expenses?id=eq.${id}`, { method: "DELETE" });
      return { deleted: true, id };
    }

    if (path === "/api/settlements" && method === "GET") {
      const { expenses, settlements } = await fetchAllCore();
      const expMap = Object.fromEntries(expenses.map((e) => [e.id, e]));
      const year = params.get("year");
      const month = params.get("month");
      const dir = params.get("direction");
      const status = params.get("status");
      const member = params.get("member");

      let pendingPay = 0;
      let pendingRec = 0;
      let paidTot = 0;
      let recTot = 0;
      const byMember = {};
      HOUSE_MEMBERS.filter((m) => m !== PRIMARY_USER).forEach((m) => (byMember[m] = { i_owe: 0, owes_me: 0 }));

      const items = [];
      settlements.forEach((s) => {
        const exp = expMap[s.expense_id];
        if (!exp || !matchesDate(exp.date, year, month)) return;
        if (s.direction === "payable") {
          if (s.status === "pending") {
            pendingPay += s.amount;
            if (byMember[s.other_member]) byMember[s.other_member].i_owe += s.amount;
          } else if (s.status === "paid") paidTot += s.amount;
        } else {
          if (s.status === "pending") {
            pendingRec += s.amount;
            if (byMember[s.other_member]) byMember[s.other_member].owes_me += s.amount;
          } else if (s.status === "received") recTot += s.amount;
        }

        if (dir && dir !== "all" && s.direction !== dir) return;
        if (member && member !== "all" && s.other_member !== member) return;
        if (status && status !== "all") {
          if (status === "settled" && !["paid", "received"].includes(s.status)) return;
          if (status !== "settled" && s.status !== status) return;
        }
        items.push({
          ...s,
          expense_name: exp.name,
          expense_date: exp.date,
          expense_category: exp.category,
          expense_total: exp.total_amount,
        });
      });

      items.sort((a, b) => {
        if ((a.status === "pending") !== (b.status === "pending")) return a.status === "pending" ? -1 : 1;
        return a.expense_date < b.expense_date ? 1 : -1;
      });

      return {
        items,
        summary: {
          pending_to_pay: Math.round(pendingPay * 100) / 100,
          pending_receivable: Math.round(pendingRec * 100) / 100,
          total_paid: Math.round(paidTot * 100) / 100,
          total_received: Math.round(recTot * 100) / 100,
          net_balance: Math.round((pendingRec - pendingPay) * 100) / 100,
        },
        member_balances: Object.entries(byMember).map(([m, v]) => ({
          member: m,
          i_owe: Math.round(v.i_owe * 100) / 100,
          owes_me: Math.round(v.owes_me * 100) / 100,
          net: Math.round((v.owes_me - v.i_owe) * 100) / 100,
        })),
      };
    }

    if (path.startsWith("/api/settlements/") && method === "PATCH") {
      const id = Number(path.split("/").pop());
      const payment_date = body.status === "pending" ? null : body.payment_date || todayISO();
      const [updated] = await sbFetch(`settlements?id=eq.${id}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: body.status, payment_date, updated_at: new Date().toISOString() }),
      });
      return updated;
    }

    if (path === "/api/analytics" && method === "GET") {
      const { expenses } = await fetchAllCore();
      const periods = getPeriods(expenses);
      const selYear = params.get("year") || periods.default_year;
      const selMonth = params.get("month") || periods.default_month;
      const filtered = expenses.filter((e) => matchesDate(e.date, selYear, selMonth));

      const catMap = {};
      let totalSpending = 0;
      filtered.forEach((e) => {
        if (e.my_share <= 0) return;
        if (!catMap[e.category]) {
          catMap[e.category] = { category: e.category, amount: 0, shared_amount: 0, personal_amount: 0, count: 0 };
        }
        catMap[e.category].amount += e.my_share;
        if (e.expense_type === "shared") catMap[e.category].shared_amount += e.my_share;
        else catMap[e.category].personal_amount += e.my_share;
        catMap[e.category].count += 1;
        totalSpending += e.my_share;
      });

      const category_breakdown = Object.values(catMap)
        .sort((a, b) => b.amount - a.amount)
        .map((c) => ({
          ...c,
          amount: Math.round(c.amount * 100) / 100,
          shared_amount: Math.round(c.shared_amount * 100) / 100,
          personal_amount: Math.round(c.personal_amount * 100) / 100,
          percentage: totalSpending > 0 ? Math.round((c.amount / totalSpending) * 1000) / 10 : 0,
        }));

      const monthly_series = [];
      if (selYear !== "all") {
        for (let i = 1; i <= 12; i++) {
          const mk = String(i).padStart(2, "0");
          const mExps = expenses.filter((e) => e.date.slice(0, 4) === selYear && e.date.slice(5, 7) === mk);
          const sh = mExps.filter((e) => e.expense_type === "shared").reduce((s, e) => s + e.my_share, 0);
          const pe = mExps.filter((e) => e.expense_type === "personal").reduce((s, e) => s + e.my_share, 0);
          monthly_series.push({
            period: `${selYear}-${mk}`,
            month: mk,
            label: MONTH_NAMES[i - 1],
            shared_spending: Math.round(sh * 100) / 100,
            personal_spending: Math.round(pe * 100) / 100,
            total_spending: Math.round((sh + pe) * 100) / 100,
          });
        }
      } else {
        const yms = Array.from(new Set(expenses.map((e) => e.date.slice(0, 7)))).sort();
        yms.forEach((ym) => {
          const mExps = expenses.filter((e) => e.date.slice(0, 7) === ym);
          const sh = mExps.filter((e) => e.expense_type === "shared").reduce((s, e) => s + e.my_share, 0);
          const pe = mExps.filter((e) => e.expense_type === "personal").reduce((s, e) => s + e.my_share, 0);
          const mIdx = Number(ym.slice(5, 7)) - 1;
          monthly_series.push({
            period: ym,
            month: ym.slice(5, 7),
            label: `${MONTH_NAMES[mIdx]} ${ym.slice(2, 4)}`,
            shared_spending: Math.round(sh * 100) / 100,
            personal_spending: Math.round(pe * 100) / 100,
            total_spending: Math.round((sh + pe) * 100) / 100,
          });
        });
      }

      const prev = { label: null, total: null, change_amount: null, change_pct: null };
      if (selYear !== "all" && selMonth !== "all") {
        const mi = Number(selMonth);
        const yi = Number(selYear);
        const pm = mi === 1 ? 12 : mi - 1;
        const py = mi === 1 ? yi - 1 : yi;
        const pym = `${py}-${String(pm).padStart(2, "0")}`;
        prev.label = `${MONTH_NAMES[pm - 1]} ${py}`;
        prev.total = Math.round(expenses.filter((e) => e.date.slice(0, 7) === pym).reduce((s, e) => s + e.my_share, 0) * 100) / 100;
        prev.change_amount = Math.round((totalSpending - prev.total) * 100) / 100;
        if (prev.total > 0) prev.change_pct = Math.round((prev.change_amount / prev.total) * 1000) / 10;
      }

      return {
        filter: { year: selYear, month: selMonth },
        periods,
        total_spending: Math.round(totalSpending * 100) / 100,
        previous_period: prev,
        highest_category: category_breakdown[0] || null,
        lowest_category: category_breakdown[category_breakdown.length - 1] || null,
        category_breakdown,
        monthly_series,
      };
    }

    if (path === "/api/settings" && method === "GET") {
      const [settingsRows, categories] = await Promise.all([
        sbFetch("settings?select=*"),
        sbFetch("categories?select=*&order=is_default.desc,name.asc"),
      ]);
      return parseSettings(settingsRows, categories);
    }

    if (path === "/api/settings" && method === "PUT") {
      const upserts = [];
      const deletes = [];
      Object.entries(body || {}).forEach(([key, val]) => {
        if (val === null || val === undefined || val === "") {
          if (key !== "default_shared_among") deletes.push(key);
        } else {
          upserts.push({ key, value: JSON.stringify(val) });
        }
      });
      if (upserts.length) {
        await sbFetch("settings?on_conflict=key", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify(upserts),
        });
      }
      for (const key of deletes) {
        await sbFetch(`settings?key=eq.${encodeURIComponent(key)}`, { method: "DELETE" });
      }
      return request("/api/settings", { method: "GET" });
    }

    if (path === "/api/income" && method === "GET") {
      const rows = await sbFetch(`income?select=*${dateRange(params)}&order=date.desc,id.desc`);
      return { items: (rows || []).map((r) => ({ ...r, amount: Number(r.amount) })) };
    }

    if (path === "/api/income" && method === "POST") {
      const [row] = await sbFetch("income", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          amount: Math.round(Number(body.amount) * 100) / 100,
          date: body.date,
          source: body.source || "Salary",
          notes: body.notes || "",
        }),
      });
      return { ...row, amount: Number(row.amount) };
    }

    if (path.startsWith("/api/income/") && method === "DELETE") {
      const id = Number(path.split("/").pop());
      await sbFetch(`income?id=eq.${id}`, { method: "DELETE" });
      return { deleted: true, id };
    }

    if (path === "/api/savings" && method === "GET") {
      const rows = await sbFetch(`savings?select=*${dateRange(params)}&order=date.desc,id.desc`);
      return { items: (rows || []).map((r) => ({ ...r, amount: Number(r.amount) })) };
    }

    if (path === "/api/savings" && method === "POST") {
      const [row] = await sbFetch("savings", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          amount: Math.round(Number(body.amount) * 100) / 100,
          date: body.date,
          kind: body.kind === "withdraw" ? "withdraw" : "deposit",
          notes: body.notes || "",
        }),
      });
      return { ...row, amount: Number(row.amount) };
    }

    if (path.startsWith("/api/savings/") && method === "DELETE") {
      const id = Number(path.split("/").pop());
      await sbFetch(`savings?id=eq.${id}`, { method: "DELETE" });
      return { deleted: true, id };
    }

    if (path === "/api/alerts/log" && method === "GET") {
      const rows = await sbFetch("alert_log?select=*&order=created_at.desc&limit=50");
      return { items: rows || [], email_ready: false };
    }

    if (path === "/api/alerts/notify" && method === "POST") {
      // Static hosting (GitHub Pages) has no server to send email: keep an in-app record only.
      await sbFetch("alert_log?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ key: body.key, level: body.level, title: body.title, message: body.message, emailed: false }),
      });
      return { sent: false, reason: "Email alerts need the Vercel backend (api/index.py)." };
    }

    if (path === "/api/alerts/test" && method === "POST") {
      throw new Error("Email needs the Vercel deployment with SMTP settings. In-app alerts still work here.");
    }

    if (path === "/api/categories" && method === "POST") {
      const existing = await sbFetch(`categories?name=ilike.${encodeURIComponent(body.name)}&select=id`);
      if (existing && existing.length) {
        throw new Error(`Category '${body.name}' already exists.`);
      }
      const [created] = await sbFetch("categories", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ name: body.name, is_default: false }),
      });
      return created;
    }

    if (path.startsWith("/api/categories/") && method === "DELETE") {
      const id = Number(path.split("/").pop());
      await sbFetch(`categories?id=eq.${id}&is_default=eq.false`, { method: "DELETE" });
      return { deleted: true };
    }

    if (path === "/api/data/clear" && method === "POST") {
      await sbFetch("expenses?id=gt.0", { method: "DELETE" });
      await sbFetch("income?id=gt.0", { method: "DELETE" });
      await sbFetch("savings?id=gt.0", { method: "DELETE" });
      await sbFetch("alert_log?key=neq.__none__", { method: "DELETE" });
      return { status: "cleared" };
    }

    throw new Error(`Unsupported route: ${method} ${path}`);
  }

  window.SupabaseExpenseStore = { request, isConfigured: () => !!(SUPABASE_URL && SUPABASE_KEY) };
})();

