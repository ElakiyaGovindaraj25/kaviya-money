(() => {
  const HOUSE_MEMBERS = ["Kaviya", "Elakiya", "Vaishali", "Swathi"];
  const PRIMARY_USER = "Kaviya";
  const MONTH_OPTIONS = [
    { value: "all", label: "All Months (Yearly)" },
    { value: "01", label: "January" },
    { value: "02", label: "February" },
    { value: "03", label: "March" },
    { value: "04", label: "April" },
    { value: "05", label: "May" },
    { value: "06", label: "June" },
    { value: "07", label: "July" },
    { value: "08", label: "August" },
    { value: "09", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
  ];

  const VIEW_META = {
    dashboard: ["Dashboard", "Kaviya's money, limits and savings at a glance"],
    "add-expense": ["Add Expense", "Record shared household bills or personal items"],
    bank: ["Bank & Income", "Your bank balance, salary and other income"],
    savings: ["My Savings", "Month-by-month savings, target and goal"],
    alerts: ["Alerts", "Limits you set, and what's close or crossed"],
    history: ["Expense History", "Review, filter, edit or delete your expenses"],
    settlements: ["My Settlements", "Track whom Kaviya needs to pay and who owes Kaviya"],
    analytics: ["Monthly Analytics", "Understand Kaviya's spending trends and category breakdown"],
    settings: ["Settings", "Your bank balance, limits, savings target, goal and email alerts"],
  };

  const state = {
    backendMode: "api", // "api" (FastAPI) | "supabase" (Direct Supabase Data API)
    activeView: "dashboard",
    settings: null,
    periods: null,
    dashFilter: { year: "", month: "" },
    histFilter: { year: "", month: "", category: "all", paid_by: "all", expense_type: "all", search: "" },
    settleFilter: { year: "all", month: "all", direction: "all", status: "all", member: "all" },
    anaFilter: { year: "", month: "" },
    expensesCache: [],
    editingExpenseId: null,
    money: null,
    savKind: "deposit",
    notifiedKeys: new Set(),
  };

  // Helpers
  const $ = (id) => document.getElementById(id);
  const { formatINR, PALETTE, renderPieChart, renderBarChart, renderLineChart, renderSavingsChart } = window.ExpenseCharts;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  async function detectBackendMode() {
    try {
      const res = await fetch("./api/health", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.status === "ok") {
          state.backendMode = "api";
          return;
        }
      }
    } catch (_) {}
    state.backendMode = "supabase";
  }

  async function api(url, options = {}) {
    if (state.backendMode === "supabase" && window.SupabaseExpenseStore) {
      return window.SupabaseExpenseStore.request(url, options);
    }
    const cleanUrl = url.startsWith("/") ? `.${url}` : url;
    const res = await fetch(cleanUrl, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        if (data.detail) {
          msg = Array.isArray(data.detail)
            ? data.detail.map((e) => e.msg).join(", ")
            : data.detail;
        }
      } catch (_) {}
      throw new Error(msg);
    }
    return res.json();
  }

  function toast(message, type = "success") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    $("toastContainer").appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function confirmDialog(title, message) {
    return new Promise((resolve) => {
      $("confirmTitle").textContent = title;
      $("confirmMessage").textContent = message;
      $("confirmModal").classList.remove("hidden");

      const cleanup = (val) => {
        $("confirmModal").classList.add("hidden");
        $("confirmOkBtn").onclick = null;
        $("confirmCancelBtn").onclick = null;
        $("closeConfirmModal").onclick = null;
        resolve(val);
      };

      $("confirmOkBtn").onclick = () => cleanup(true);
      $("confirmCancelBtn").onclick = () => cleanup(false);
      $("closeConfirmModal").onclick = () => cleanup(false);
    });
  }

  function statusBadge(status) {
    const map = {
      Personal: "pill-purple",
      Paid: "pill-green",
      "All Received": "pill-green",
      Settled: "pill-green",
      "Partially Received": "pill-amber",
      "Owed to Me": "pill-blue",
      "Pending Pay": "pill-red",
      "Not Involved": "pill-neutral",
    };
    const cls = map[status] || "pill-neutral";
    return `<span class="pill-badge ${cls}">${escapeHtml(status)}</span>`;
  }

  function populateYearSelect(selectEl, years, selected, includeAll = true) {
    const opts = [];
    if (includeAll) opts.push(`<option value="all">All Years</option>`);
    years.forEach((y) => opts.push(`<option value="${y}">${y}</option>`));
    selectEl.innerHTML = opts.join("");
    selectEl.value = selected;
  }

  function populateMonthSelect(selectEl, selected) {
    selectEl.innerHTML = MONTH_OPTIONS.map(
      (m) => `<option value="${m.value}">${m.label}</option>`
    ).join("");
    selectEl.value = selected;
  }

  function populateCategorySelect(selectEl, includeAll = false, selected = "all") {
    const cats = (state.settings?.categories || []).map((c) => c.name);
    const opts = [];
    if (includeAll) opts.push(`<option value="all">All Categories</option>`);
    cats.forEach((c) => opts.push(`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`));
    selectEl.innerHTML = opts.join("");
    if (selected) selectEl.value = selected;
  }

  // Navigation
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    $(`view-${viewName}`).classList.add("active");

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    document.querySelectorAll(".bn-item[data-view], .bn-add").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    const [title, subtitle] = VIEW_META[viewName] || ["Kaviya's Money Tracker", ""];
    $("pageTitle").textContent = title;
    $("pageSubtitle").textContent = subtitle;

    closeSidebar();
    window.scrollTo(0, 0);

    if (viewName === "dashboard") loadDashboard();
    else if (viewName === "add-expense") initAddForm();
    else if (viewName === "bank") loadBank();
    else if (viewName === "savings") loadSavings();
    else if (viewName === "alerts") loadAlerts();
    else if (viewName === "history") loadHistory();
    else if (viewName === "settlements") loadSettlements();
    else if (viewName === "analytics") loadAnalytics();
    else if (viewName === "settings") renderSettingsView();
  }

  function openSidebar() {
    $("sidebar").classList.add("open");
    $("sidebarBackdrop").classList.remove("hidden");
  }

  function closeSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.add("hidden");
  }

  async function refreshBadge() {
    try {
      const data = await api("/api/settlements?status=pending");
      const count = data.items.length;
      const badge = $("pendingBadge");
      badge.textContent = String(count);
      badge.classList.toggle("hidden", count === 0);
    } catch (_) {}
  }

  // =========================================================================
  // DASHBOARD
  // =========================================================================
  async function loadDashboard() {
    const params = new URLSearchParams();
    if (state.dashFilter.year) params.set("year", state.dashFilter.year);
    if (state.dashFilter.month) params.set("month", state.dashFilter.month);

    const [data] = await Promise.all([api(`/api/dashboard?${params.toString()}`), refreshMoney()]);
    state.periods = data.periods;
    renderMoneyHero();

    if (!state.dashFilter.year) state.dashFilter.year = data.filter.year;
    if (!state.dashFilter.month) state.dashFilter.month = data.filter.month;

    populateYearSelect($("dashYear"), data.periods.years, state.dashFilter.year, true);
    populateMonthSelect($("dashMonth"), state.dashFilter.month);

    const c = data.cards;
    $("kpiTotalSpending").textContent = formatINR(c.total_monthly_spending);
    $("kpiSharedSpending").textContent = formatINR(c.total_shared_expenses);
    $("kpiPendingPay").textContent = formatINR(c.pending_amount_to_pay);
    $("kpiOthersOwe").textContent = formatINR(c.amount_others_owe_me);
    $("kpiPersonalSpending").textContent = formatINR(c.total_personal_expenses);

    $("kpiPendingPayHint").textContent =
      c.overall_pending_to_pay !== c.pending_amount_to_pay
        ? `Overall unpaid across all months: ${formatINR(c.overall_pending_to_pay)}`
        : "Pending to roommates";

    $("kpiOthersOweHint").textContent =
      c.overall_others_owe_me !== c.amount_others_owe_me
        ? `Overall owed across all months: ${formatINR(c.overall_others_owe_me)}`
        : "Pending receivables";

    // Budget progress
    const budget = data.monthly_budget || 0;
    const showBudget = state.dashFilter.month !== "all" && budget > 0;
    $("dashBudgetWrap").classList.toggle("hidden", !showBudget);
    if (showBudget) {
      const pct = Math.min(100, Math.round((c.total_monthly_spending / budget) * 100));
      $("dashBudgetText").textContent = `${formatINR(c.total_monthly_spending)} / ${formatINR(budget)} (${pct}%)`;
      const bar = $("dashBudgetBar");
      bar.style.width = `${pct}%`;
      bar.classList.toggle("over", c.total_monthly_spending > budget);
    }

    // Category breakdown
    renderPieChart($("dashPieChart"), data.category_breakdown, { size: 205, showLegend: false });
    const barsEl = $("dashCategoryBars");
    if (!data.category_breakdown.length) {
      barsEl.innerHTML = `<div class="empty-state">No expenses recorded in this period.</div>`;
    } else {
      barsEl.innerHTML = data.category_breakdown
        .slice(0, 6)
        .map((item, idx) => {
          const color = PALETTE[idx % PALETTE.length];
          return `
            <div class="cat-bar-row">
              <div class="cat-bar-meta">
                <span>${escapeHtml(item.category)}</span>
                <strong>${formatINR(item.amount)} (${item.percentage}%)</strong>
              </div>
              <div class="cat-bar-track">
                <div class="cat-bar-fill" style="width:${item.percentage}%;background:${color};"></div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Pending Settlements preview
    const pendingEl = $("dashPendingList");
    if (!data.pending_settlements.length) {
      pendingEl.innerHTML = `<div class="empty-state">All settled up! No pending payments or receivables.</div>`;
    } else {
      pendingEl.innerHTML = data.pending_settlements
        .map((s) => {
          const isPay = s.direction === "payable";
          const actionStatus = isPay ? "paid" : "received";
          const actionLabel = isPay ? "Mark Paid" : "Mark Received";
          const btnClass = isPay ? "btn-red" : "btn-green";
          return `
            <div class="settlement-mini-item ${s.direction}">
              <div>
                <strong>${isPay ? `You owe ${escapeHtml(s.other_member)}` : `${escapeHtml(s.other_member)} owes you`}</strong>
                <div class="exp-sub">${escapeHtml(s.expense_name)} • ${s.expense_date}</div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                <strong style="color:${isPay ? "var(--red)" : "var(--green)"};font-variant-numeric:tabular-nums;">
                  ${formatINR(s.amount)}
                </strong>
                <button class="btn btn-sm ${btnClass}" data-quick-settle="${s.id}" data-status="${actionStatus}">
                  ${actionLabel}
                </button>
              </div>
            </div>
          `;
        })
        .join("");

      pendingEl.querySelectorAll("[data-quick-settle]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-quick-settle");
          const status = btn.getAttribute("data-status");
          await api(`/api/settlements/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ status, payment_date: todayISO() }),
          });
          toast(status === "paid" ? "Marked as Paid" : "Marked as Received");
          await Promise.all([loadDashboard(), refreshBadge()]);
          await notifyAlerts();
        });
      });
    }

    // Recent expenses
    const recentBody = $("dashRecentBody");
    if (!data.recent_expenses.length) {
      recentBody.innerHTML = `<tr><td colspan="7"><div class="empty-state">No expenses in this period.</div></td></tr>`;
    } else {
      recentBody.innerHTML = data.recent_expenses
        .map(
          (e) => `
          <tr>
            <td>${e.date}</td>
            <td>
              <strong>${escapeHtml(e.name)}</strong>
              <div class="exp-sub">${e.expense_type === "personal" ? "Personal" : `${e.shared_among.length} members • ${e.split_type.replace("_", " ")}`}</div>
            </td>
            <td><span class="pill-badge pill-neutral">${escapeHtml(e.category)}</span></td>
            <td>${escapeHtml(e.paid_by)}</td>
            <td class="num">${formatINR(e.total_amount)}</td>
            <td class="num"><strong>${formatINR(e.my_share)}</strong></td>
            <td>${statusBadge(e.my_payment_status)}</td>
          </tr>
        `
        )
        .join("");
    }
  }

  // =========================================================================
  // SHARED EXPENSE FORM BUILDER (Used by Add Expense & Edit Modal)
  // =========================================================================
  function buildExpenseForm(formEl, previewEl, initialData = null, onSubmit) {
    const categories = (state.settings?.categories || []).map((c) => c.name);
    const defaultMembers = state.settings?.default_shared_among || [...HOUSE_MEMBERS];

    const formState = {
      name: initialData?.name || "",
      total_amount: initialData ? String(initialData.total_amount) : "",
      date: initialData?.date || todayISO(),
      category: initialData?.category || (categories[0] || "Groceries"),
      expense_type: initialData?.expense_type || "shared",
      paid_by: initialData?.paid_by || PRIMARY_USER,
      shared_among: initialData?.shared_among ? [...initialData.shared_among] : [...defaultMembers],
      split_type: initialData?.split_type || "equal",
      custom_amounts: {},
      custom_percentages: {},
      notes: initialData?.notes || "",
    };

    HOUSE_MEMBERS.forEach((m) => {
      const detail = initialData?.split_details?.[m];
      formState.custom_amounts[m] = detail ? String(detail.amount) : "";
      formState.custom_percentages[m] = detail ? String(detail.percentage) : "";
    });

    function renderForm() {
      const isPersonal = formState.expense_type === "personal";
      if (isPersonal) {
        formState.paid_by = PRIMARY_USER;
      }

      formEl.innerHTML = `
        <div class="form-grid-2">
          <div class="field">
            <label>Expense Name *</label>
            <input name="name" type="text" class="input" placeholder="e.g. Electricity Bill" value="${escapeHtml(formState.name)}" required />
          </div>
          <div class="field">
            <label>Amount (₹) *</label>
            <input name="total_amount" type="number" min="0.01" step="0.01" class="input" placeholder="e.g. 2000" value="${escapeHtml(formState.total_amount)}" required />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label>Date *</label>
            <input name="date" type="date" class="input" value="${escapeHtml(formState.date)}" required />
          </div>
          <div class="field">
            <label>Category *</label>
            <select name="category" class="input">
              ${categories
                .map(
                  (c) => `<option value="${escapeHtml(c)}" ${formState.category === c ? "selected" : ""}>${escapeHtml(c)}</option>`
                )
                .join("")}
            </select>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label>Expense Type *</label>
            <div class="segmented">
              <button type="button" class="seg-btn ${formState.expense_type === "shared" ? "active" : ""}" data-type="shared">Shared Expense</button>
              <button type="button" class="seg-btn ${formState.expense_type === "personal" ? "active" : ""}" data-type="personal">Personal Expense</button>
            </div>
          </div>

          <div class="field">
            <label>Who Paid? *</label>
            <select name="paid_by" class="input" ${isPersonal ? "disabled" : ""}>
              ${HOUSE_MEMBERS.map(
                (m) => `<option value="${m}" ${formState.paid_by === m ? "selected" : ""}>${m}${m === PRIMARY_USER ? " (Me)" : ""}</option>`
              ).join("")}
            </select>
            ${isPersonal ? `<span class="exp-sub">Personal expenses are always paid by ${PRIMARY_USER} with no settlement.</span>` : ""}
          </div>
        </div>

        <div class="field ${isPersonal ? "hidden" : ""}" id="sharedAmongWrap">
          <label>Shared Among *</label>
          <div class="checkbox-pills">
            ${HOUSE_MEMBERS.map((m) => {
              const checked = formState.shared_among.includes(m);
              return `
                <label class="member-pill ${checked ? "checked" : ""}">
                  <input type="checkbox" data-member="${m}" ${checked ? "checked" : ""} style="display:none;" />
                  <span>${checked ? "✓ " : ""}${m}${m === PRIMARY_USER ? " (Me)" : ""}</span>
                </label>
              `;
            }).join("")}
          </div>
        </div>

        <div class="field ${isPersonal ? "hidden" : ""}" id="splitTypeWrap">
          <label>Split Type</label>
          <div class="segmented-3">
            <button type="button" class="seg-btn ${formState.split_type === "equal" ? "active" : ""}" data-split="equal">Equally</button>
            <button type="button" class="seg-btn ${formState.split_type === "custom_amount" ? "active" : ""}" data-split="custom_amount">Custom Amount</button>
            <button type="button" class="seg-btn ${formState.split_type === "custom_percentage" ? "active" : ""}" data-split="custom_percentage">Custom %</button>
          </div>
        </div>

        <div class="split-rows ${isPersonal || formState.split_type === "equal" ? "hidden" : ""}" id="customSplitRows"></div>

        <div class="field">
          <label>Notes (optional)</label>
          <input name="notes" type="text" class="input" placeholder="e.g. Monthly bill split" value="${escapeHtml(formState.notes)}" maxlength="300" />
        </div>

        <div class="form-error hidden" id="formErrorBox"></div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          ${initialData ? `<button type="button" class="btn btn-outline" id="cancelModalFormBtn">Cancel</button>` : ""}
          <button type="submit" class="btn btn-primary">${initialData ? "Save Changes" : "Save Expense"}</button>
        </div>
      `;

      renderCustomSplitRows();
      bindFormEvents();
      updatePreview();
    }

    function renderCustomSplitRows() {
      const box = formEl.querySelector("#customSplitRows");
      if (!box || formState.expense_type === "personal" || formState.split_type === "equal") return;

      const members = HOUSE_MEMBERS.filter((m) => formState.shared_among.includes(m));
      const totalAmt = Number(formState.total_amount) || 0;
      const isAmt = formState.split_type === "custom_amount";

      box.innerHTML = `
        ${members
          .map((m) => {
            const val = isAmt ? formState.custom_amounts[m] : formState.custom_percentages[m];
            const derived = isAmt
              ? totalAmt > 0
                ? `${(((Number(val) || 0) / totalAmt) * 100).toFixed(1)}%`
                : "0%"
              : formatINR((totalAmt * (Number(val) || 0)) / 100);
            return `
              <div class="split-row">
                <strong>${m}${m === PRIMARY_USER ? " (Me)" : ""}</strong>
                <input type="number" min="0" step="0.01" class="input custom-split-input"
                  data-split-member="${m}" placeholder="${isAmt ? "₹ Amount" : "% Share"}" value="${escapeHtml(val)}" />
                <span class="num muted" data-derived-for="${m}">${derived}</span>
              </div>
            `;
          })
          .join("")}
        <div class="split-total-bar" id="splitTotalBar"></div>
      `;
      updateSplitTotalBar();
    }

    function updateSplitTotalBar() {
      const bar = formEl.querySelector("#splitTotalBar");
      if (!bar) return;
      const members = HOUSE_MEMBERS.filter((m) => formState.shared_among.includes(m));
      const totalAmt = Number(formState.total_amount) || 0;
      if (formState.split_type === "custom_amount") {
        const sum = members.reduce((s, m) => s + (Number(formState.custom_amounts[m]) || 0), 0);
        const diff = totalAmt - sum;
        const ok = Math.abs(diff) <= 0.02;
        bar.innerHTML = `
          <span>Entered Total: ${formatINR(sum)} / ${formatINR(totalAmt)}</span>
          <span style="color:${ok ? "var(--green)" : "var(--red)"}">
            ${ok ? "Balanced ✓" : `Remaining: ${formatINR(diff)}`}
          </span>
        `;
      } else {
        const sumPct = members.reduce((s, m) => s + (Number(formState.custom_percentages[m]) || 0), 0);
        const diff = 100 - sumPct;
        const ok = Math.abs(diff) <= 0.05;
        bar.innerHTML = `
          <span>Total Percentage: ${sumPct.toFixed(1)}% / 100%</span>
          <span style="color:${ok ? "var(--green)" : "var(--red)"}">
            ${ok ? "Balanced ✓" : `Remaining: ${diff.toFixed(1)}%`}
          </span>
        `;
      }
    }

    function computeClientPreview() {
      const amount = Number(formState.total_amount) || 0;
      if (amount <= 0) return { valid: false, reason: `Enter an amount to preview ${PRIMARY_USER}'s share.` };

      if (formState.expense_type === "personal") {
        return {
          valid: true,
          swathiShare: amount,
          shares: { [PRIMARY_USER]: amount },
          settlements: [],
          summaryText: `Personal expense — 100% counted for ${PRIMARY_USER}, no settlement needed.`,
        };
      }

      const members = HOUSE_MEMBERS.filter((m) => formState.shared_among.includes(m));
      if (!members.length) {
        return { valid: false, reason: "Select at least one member under Shared Among." };
      }

      const shares = {};
      if (formState.split_type === "equal") {
        const each = amount / members.length;
        members.forEach((m) => (shares[m] = Math.round(each * 100) / 100));
      } else if (formState.split_type === "custom_amount") {
        members.forEach((m) => (shares[m] = Number(formState.custom_amounts[m]) || 0));
      } else {
        members.forEach((m) => (shares[m] = Math.round(((amount * (Number(formState.custom_percentages[m]) || 0)) / 100) * 100) / 100));
      }

      const swathiShare = shares[PRIMARY_USER] || 0;
      const settlements = [];
      if (formState.paid_by === PRIMARY_USER) {
        members.forEach((m) => {
          if (m !== PRIMARY_USER && (shares[m] || 0) > 0) {
            settlements.push({ dir: "receivable", member: m, amount: shares[m] });
          }
        });
      } else if (swathiShare > 0) {
        settlements.push({ dir: "payable", member: formState.paid_by, amount: swathiShare });
      }

      return { valid: true, swathiShare, shares, settlements };
    }

    function updatePreview() {
      if (!previewEl) return;
      const prev = computeClientPreview();
      if (!prev.valid) {
        previewEl.innerHTML = `<div class="empty-state">${escapeHtml(prev.reason)}</div>`;
        return;
      }

      const totalOwedToMe = prev.settlements
        .filter((s) => s.dir === "receivable")
        .reduce((a, b) => a + b.amount, 0);
      const totalIOwe = prev.settlements
        .filter((s) => s.dir === "payable")
        .reduce((a, b) => a + b.amount, 0);

      let settleHtml = "";
      if (formState.expense_type === "personal") {
        settleHtml = `<div class="preview-row"><span>Settlement Impact</span><span class="pill-badge pill-purple">None (Personal)</span></div>`;
      } else if (prev.settlements.length === 0) {
        settleHtml = `<div class="preview-row"><span>Settlement Impact</span><span class="pill-badge pill-neutral">No balance change for ${PRIMARY_USER}</span></div>`;
      } else {
        settleHtml = prev.settlements
          .map(
            (s) => `
            <div class="preview-row">
              <span>${s.dir === "payable" ? `You owe <strong>${s.member}</strong>` : `<strong>${s.member}</strong> owes you`}</span>
              <strong style="color:${s.dir === "payable" ? "var(--red)" : "var(--green)"}">${formatINR(s.amount)}</strong>
            </div>
          `
          )
          .join("");
      }

      previewEl.innerHTML = `
        <div class="preview-highlight">
          <div class="kpi-label">My Share (Counts Toward My Spending)</div>
          <div class="big">${formatINR(prev.swathiShare)}</div>
          ${
            formState.expense_type === "shared"
              ? `<div class="kpi-hint">Out of ${formatINR(Number(formState.total_amount) || 0)} total bill</div>`
              : `<div class="kpi-hint">100% personal expense</div>`
          }
        </div>
        ${
          totalOwedToMe > 0
            ? `<div class="preview-row"><span>Total Others Owe Me</span><strong style="color:var(--green)">+${formatINR(totalOwedToMe)}</strong></div>`
            : ""
        }
        ${
          totalIOwe > 0
            ? `<div class="preview-row"><span>Total I Need to Pay</span><strong style="color:var(--red)">-${formatINR(totalIOwe)}</strong></div>`
            : ""
        }
        <div class="preview-list">${settleHtml}</div>
      `;
    }

    function bindFormEvents() {
      formEl.querySelector('[name="name"]').addEventListener("input", (e) => {
        formState.name = e.target.value;
      });
      formEl.querySelector('[name="total_amount"]').addEventListener("input", (e) => {
        formState.total_amount = e.target.value;
        updateSplitTotalBar();
        updatePreview();
      });
      formEl.querySelector('[name="date"]').addEventListener("input", (e) => {
        formState.date = e.target.value;
      });
      formEl.querySelector('[name="category"]').addEventListener("change", (e) => {
        formState.category = e.target.value;
      });
      formEl.querySelector('[name="paid_by"]').addEventListener("change", (e) => {
        formState.paid_by = e.target.value;
        updatePreview();
      });
      formEl.querySelector('[name="notes"]').addEventListener("input", (e) => {
        formState.notes = e.target.value;
      });

      formEl.querySelectorAll("[data-type]").forEach((btn) => {
        btn.addEventListener("click", () => {
          formState.expense_type = btn.getAttribute("data-type");
          if (formState.expense_type === "personal") {
            formState.category = categories.includes("Personal") ? "Personal" : formState.category;
          }
          renderForm();
        });
      });

      formEl.querySelectorAll("[data-split]").forEach((btn) => {
        btn.addEventListener("click", () => {
          formState.split_type = btn.getAttribute("data-split");
          const members = HOUSE_MEMBERS.filter((m) => formState.shared_among.includes(m));
          const amt = Number(formState.total_amount) || 0;
          if (formState.split_type === "custom_amount" && members.length && amt > 0) {
            const empty = members.every((m) => !formState.custom_amounts[m]);
            if (empty) {
              const each = (amt / members.length).toFixed(2);
              members.forEach((m) => (formState.custom_amounts[m] = each));
            }
          }
          if (formState.split_type === "custom_percentage" && members.length) {
            const empty = members.every((m) => !formState.custom_percentages[m]);
            if (empty) {
              const eachPct = (100 / members.length).toFixed(2);
              members.forEach((m) => (formState.custom_percentages[m] = eachPct));
            }
          }
          renderForm();
        });
      });

      formEl.querySelectorAll("[data-member]").forEach((cb) => {
        cb.addEventListener("change", () => {
          const m = cb.getAttribute("data-member");
          if (cb.checked && !formState.shared_among.includes(m)) {
            formState.shared_among.push(m);
          } else if (!cb.checked) {
            formState.shared_among = formState.shared_among.filter((x) => x !== m);
          }
          renderForm();
        });
      });

      formEl.querySelectorAll(".custom-split-input").forEach((inp) => {
        inp.addEventListener("input", () => {
          const m = inp.getAttribute("data-split-member");
          if (formState.split_type === "custom_amount") {
            formState.custom_amounts[m] = inp.value;
            const totalAmt = Number(formState.total_amount) || 0;
            const dEl = formEl.querySelector(`[data-derived-for="${m}"]`);
            if (dEl) dEl.textContent = totalAmt > 0 ? `${(((Number(inp.value) || 0) / totalAmt) * 100).toFixed(1)}%` : "0%";
          } else {
            formState.custom_percentages[m] = inp.value;
            const totalAmt = Number(formState.total_amount) || 0;
            const dEl = formEl.querySelector(`[data-derived-for="${m}"]`);
            if (dEl) dEl.textContent = formatINR((totalAmt * (Number(inp.value) || 0)) / 100);
          }
          updateSplitTotalBar();
          updatePreview();
        });
      });

      const cancelBtn = formEl.querySelector("#cancelModalFormBtn");
      if (cancelBtn) {
        cancelBtn.addEventListener("click", () => $("editModal").classList.add("hidden"));
      }

      formEl.onsubmit = async (e) => {
        e.preventDefault();
        const errBox = formEl.querySelector("#formErrorBox");
        errBox.classList.add("hidden");

        const totalAmount = Number(formState.total_amount);
        if (!formState.name.trim()) {
          errBox.textContent = "Please enter an expense name.";
          errBox.classList.remove("hidden");
          return;
        }
        if (!(totalAmount > 0)) {
          errBox.textContent = "Amount must be greater than ₹0.";
          errBox.classList.remove("hidden");
          return;
        }

        const customValues = {};
        if (formState.expense_type === "shared") {
          const members = HOUSE_MEMBERS.filter((m) => formState.shared_among.includes(m));
          if (!members.length) {
            errBox.textContent = "Please select at least one member in Shared Among.";
            errBox.classList.remove("hidden");
            return;
          }
          if (formState.split_type === "custom_amount") {
            members.forEach((m) => (customValues[m] = Number(formState.custom_amounts[m]) || 0));
          } else if (formState.split_type === "custom_percentage") {
            members.forEach((m) => (customValues[m] = Number(formState.custom_percentages[m]) || 0));
          }
        }

        const payload = {
          name: formState.name.trim(),
          total_amount: totalAmount,
          date: formState.date,
          category: formState.category,
          paid_by: formState.expense_type === "personal" ? PRIMARY_USER : formState.paid_by,
          expense_type: formState.expense_type,
          shared_among: formState.expense_type === "personal" ? [PRIMARY_USER] : formState.shared_among,
          split_type: formState.expense_type === "personal" ? "equal" : formState.split_type,
          custom_values: customValues,
          notes: formState.notes.trim(),
        };

        try {
          await onSubmit(payload);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove("hidden");
        }
      };
    }

    renderForm();
    return {
      setPreset: (name, cat) => {
        formState.name = name;
        if (categories.includes(cat)) formState.category = cat;
        renderForm();
      },
    };
  }

  let addFormController = null;
  function initAddForm() {
    addFormController = buildExpenseForm($("addExpenseForm"), $("addPreviewBody"), null, async (payload) => {
      await api("/api/expenses", { method: "POST", body: JSON.stringify(payload) });
      toast("Expense saved & your share updated!");
      await Promise.all([refreshBadge(), afterMoneyChange()]);
      state.dashFilter.year = payload.date.slice(0, 4);
      state.dashFilter.month = payload.date.slice(5, 7);
      switchView("dashboard");
    });
  }

  // =========================================================================
  // EXPENSE HISTORY
  // =========================================================================
  function getHistoryQueryParams() {
    const p = new URLSearchParams();
    if (state.histFilter.year) p.set("year", state.histFilter.year);
    if (state.histFilter.month) p.set("month", state.histFilter.month);
    if (state.histFilter.category !== "all") p.set("category", state.histFilter.category);
    if (state.histFilter.paid_by !== "all") p.set("paid_by", state.histFilter.paid_by);
    if (state.histFilter.expense_type !== "all") p.set("expense_type", state.histFilter.expense_type);
    if (state.histFilter.search.trim()) p.set("search", state.histFilter.search.trim());
    return p.toString();
  }

  async function loadHistory() {
    if (!state.periods) {
      const dash = await api("/api/dashboard");
      state.periods = dash.periods;
    }
    if (!state.histFilter.year) state.histFilter.year = "all";
    if (!state.histFilter.month) state.histFilter.month = "all";

    populateYearSelect($("histYear"), state.periods.years, state.histFilter.year, true);
    populateMonthSelect($("histMonth"), state.histFilter.month);
    populateCategorySelect($("histCategory"), true, state.histFilter.category);

    const data = await api(`/api/expenses?${getHistoryQueryParams()}`);
    state.expensesCache = data.items;

    const totalShare = data.items.reduce((s, e) => s + e.my_share, 0);
    $("histSummaryText").textContent = `Showing ${data.items.length} expenses • Total My Share: ${formatINR(totalShare)}`;

    const tbody = $("historyTableBody");
    if (!data.items.length) {
      tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state">No expenses match your filters.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = data.items
      .map(
        (e) => `
        <tr>
          <td>${e.date}</td>
          <td>
            <strong>${escapeHtml(e.name)}</strong>
            <div class="exp-sub">${
              e.expense_type === "personal"
                ? "Personal Expense"
                : `${e.shared_among.join(", ")} • ${e.split_type.replace("_", " ")}`
            }</div>
          </td>
          <td><span class="pill-badge pill-neutral">${escapeHtml(e.category)}</span></td>
          <td class="num">${formatINR(e.total_amount)}</td>
          <td>${escapeHtml(e.paid_by)}</td>
          <td class="num"><strong>${formatINR(e.my_share)}</strong></td>
          <td>${statusBadge(e.my_payment_status)}</td>
          <td class="actions-col">
            <button class="btn btn-sm btn-soft" data-edit-exp="${e.id}">Edit</button>
            <button class="btn btn-sm btn-red" data-del-exp="${e.id}">Delete</button>
          </td>
        </tr>
      `
      )
      .join("");

    tbody.querySelectorAll("[data-edit-exp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-edit-exp"));
        const exp = state.expensesCache.find((x) => x.id === id);
        if (!exp) return;
        $("editModal").classList.remove("hidden");
        buildExpenseForm($("editExpenseForm"), $("editPreviewBody"), exp, async (payload) => {
          await api(`/api/expenses/${id}`, { method: "PUT", body: JSON.stringify(payload) });
          $("editModal").classList.add("hidden");
          toast("Expense updated & balances recalculated!");
          await Promise.all([loadHistory(), refreshBadge(), afterMoneyChange()]);
        });
      });
    });

    tbody.querySelectorAll("[data-del-exp]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-del-exp"));
        const exp = state.expensesCache.find((x) => x.id === id);
        const ok = await confirmDialog(
          "Delete Expense",
          `Delete "${exp?.name || "this expense"}"? Any linked settlements for ${PRIMARY_USER} will also be removed.`
        );
        if (!ok) return;
        await api(`/api/expenses/${id}`, { method: "DELETE" });
        toast("Expense deleted");
        await Promise.all([loadHistory(), refreshBadge(), afterMoneyChange()]);
      });
    });
  }

  // =========================================================================
  // MY SETTLEMENTS
  // =========================================================================
  async function loadSettlements() {
    if (!state.periods) {
      const dash = await api("/api/dashboard");
      state.periods = dash.periods;
    }

    populateYearSelect($("settleYear"), state.periods.years, state.settleFilter.year, true);
    populateMonthSelect($("settleMonth"), state.settleFilter.month);
    $("settleDirection").value = state.settleFilter.direction;
    $("settleStatus").value = state.settleFilter.status;
    $("settleMember").value = state.settleFilter.member;

    const p = new URLSearchParams();
    if (state.settleFilter.year !== "all") p.set("year", state.settleFilter.year);
    if (state.settleFilter.month !== "all") p.set("month", state.settleFilter.month);
    if (state.settleFilter.direction !== "all") p.set("direction", state.settleFilter.direction);
    if (state.settleFilter.status !== "all") p.set("status", state.settleFilter.status);
    if (state.settleFilter.member !== "all") p.set("member", state.settleFilter.member);

    const data = await api(`/api/settlements?${p.toString()}`);
    const s = data.summary;

    $("settleToPay").textContent = formatINR(s.pending_to_pay);
    $("settlePaidTotal").textContent = `Already paid: ${formatINR(s.total_paid)}`;
    $("settleReceivable").textContent = formatINR(s.pending_receivable);
    $("settleReceivedTotal").textContent = `Already received: ${formatINR(s.total_received)}`;
    $("settleNet").textContent = `${s.net_balance >= 0 ? "+" : "-"}${formatINR(Math.abs(s.net_balance))}`;

    // Member balances (strictly Kaviya vs each friend)
    $("memberBalanceGrid").innerHTML = data.member_balances
      .map((mb) => {
        const netPos = mb.net >= 0;
        return `
          <div class="member-bal-card">
            <div class="member-bal-head">
              <strong>${PRIMARY_USER} ↔ ${escapeHtml(mb.member)}</strong>
              <span class="pill-badge ${mb.net === 0 ? "pill-neutral" : netPos ? "pill-green" : "pill-red"}">
                ${mb.net === 0 ? "Settled" : netPos ? `Owes me ${formatINR(mb.net)}` : `I owe ${formatINR(Math.abs(mb.net))}`}
              </span>
            </div>
            <div class="member-bal-rows">
              <div><span class="muted">Pending I Need to Pay:</span><strong style="color:var(--red)">${formatINR(mb.i_owe)}</strong></div>
              <div><span class="muted">Pending Owes Me:</span><strong style="color:var(--green)">${formatINR(mb.owes_me)}</strong></div>
            </div>
          </div>
        `;
      })
      .join("");

    const tbody = $("settlementsTableBody");
    if (!data.items.length) {
      tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state">No settlement records match these filters.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = data.items
      .map((item) => {
        const isPay = item.direction === "payable";
        const isPending = item.status === "pending";
        const dirBadge = isPay
          ? `<span class="pill-badge pill-red">I Need to Pay</span>`
          : `<span class="pill-badge pill-green">Owes Me</span>`;

        const stBadge =
          item.status === "pending"
            ? `<span class="pill-badge pill-amber">Pending</span>`
            : item.status === "paid"
            ? `<span class="pill-badge pill-green">Paid</span>`
            : `<span class="pill-badge pill-green">Received</span>`;

        const actionBtn = isPending
          ? `<button class="btn btn-sm ${isPay ? "btn-red" : "btn-green"}" data-settle-id="${item.id}" data-new-status="${isPay ? "paid" : "received"}">
              ${isPay ? "Mark as Paid" : "Mark as Received"}
            </button>`
          : `<button class="btn btn-sm btn-outline" data-settle-id="${item.id}" data-new-status="pending">
              Mark Pending
            </button>`;

        return `
          <tr>
            <td>${item.expense_date}</td>
            <td>
              <strong>${escapeHtml(item.expense_name)}</strong>
              <div class="exp-sub">${escapeHtml(item.expense_category)} • Bill ${formatINR(item.expense_total)}</div>
            </td>
            <td>${dirBadge}</td>
            <td><strong>${escapeHtml(item.other_member)}</strong></td>
            <td class="num"><strong style="color:${isPay ? "var(--red)" : "var(--green)"}">${formatINR(item.amount)}</strong></td>
            <td>${stBadge}</td>
            <td>
              ${
                isPending
                  ? `<input type="date" class="input" style="padding:5px 8px;width:136px;" data-pay-date="${item.id}" value="${todayISO()}" />`
                  : `<span>${item.payment_date || "—"}</span>`
              }
            </td>
            <td class="actions-col">${actionBtn}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-settle-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-settle-id");
        const status = btn.getAttribute("data-new-status");
        const dateInput = tbody.querySelector(`[data-pay-date="${id}"]`);
        const payment_date = status === "pending" ? null : dateInput?.value || todayISO();

        await api(`/api/settlements/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status, payment_date }),
        });
        toast(
          status === "paid"
            ? "Marked as Paid! Pending balance updated."
            : status === "received"
            ? "Marked as Received! Pending balance updated."
            : "Reverted to Pending."
        );
        await Promise.all([loadSettlements(), refreshBadge(), afterMoneyChange()]);
      });
    });
  }

  // =========================================================================
  // MONTHLY ANALYTICS
  // =========================================================================
  async function loadAnalytics() {
    const p = new URLSearchParams();
    if (state.anaFilter.year) p.set("year", state.anaFilter.year);
    if (state.anaFilter.month) p.set("month", state.anaFilter.month);

    const data = await api(`/api/analytics?${p.toString()}`);
    state.periods = data.periods;
    if (!state.anaFilter.year) state.anaFilter.year = data.filter.year;
    if (!state.anaFilter.month) state.anaFilter.month = data.filter.month;

    populateYearSelect($("anaYear"), data.periods.years, state.anaFilter.year, true);
    populateMonthSelect($("anaMonth"), state.anaFilter.month);

    $("anaTotalSpending").textContent = formatINR(data.total_spending);

    const prev = data.previous_period;
    if (prev && prev.label && prev.change_amount !== null) {
      const sign = prev.change_amount >= 0 ? "+" : "-";
      const pctText = prev.change_pct !== null ? ` (${prev.change_pct >= 0 ? "+" : ""}${prev.change_pct}%)` : "";
      $("anaMomDiff").textContent = `${sign}${formatINR(Math.abs(prev.change_amount))}`;
      $("anaMomHint").textContent = `vs ${prev.label} (${formatINR(prev.total)})${pctText}`;
    } else {
      $("anaMomDiff").textContent = "—";
      $("anaMomHint").textContent = "Select a specific month to compare";
    }

    if (data.highest_category) {
      $("anaHighestCat").textContent = data.highest_category.category;
      $("anaHighestAmt").textContent = `${formatINR(data.highest_category.amount)} (${data.highest_category.percentage}%)`;
    } else {
      $("anaHighestCat").textContent = "—";
      $("anaHighestAmt").textContent = "No expenses";
    }

    if (data.lowest_category) {
      $("anaLowestCat").textContent = data.lowest_category.category;
      $("anaLowestAmt").textContent = `${formatINR(data.lowest_category.amount)} (${data.lowest_category.percentage}%)`;
    } else {
      $("anaLowestCat").textContent = "—";
      $("anaLowestAmt").textContent = "No expenses";
    }

    renderPieChart($("anaPieChart"), data.category_breakdown, { size: 235 });
    renderBarChart($("anaBarChart"), data.monthly_series);
    renderLineChart($("anaLineChart"), data.monthly_series);

    const tbody = $("anaCategoryTableBody");
    const tfoot = $("anaCategoryTableFoot");
    if (!data.category_breakdown.length) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No spending records for this period.</div></td></tr>`;
      tfoot.innerHTML = "";
    } else {
      let totItems = 0;
      let totShared = 0;
      let totPersonal = 0;
      tbody.innerHTML = data.category_breakdown
        .map((c, idx) => {
          totItems += c.count;
          totShared += c.shared_amount;
          totPersonal += c.personal_amount;
          return `
            <tr>
              <td>
                <span style="display:inline-flex;align-items:center;gap:8px;">
                  <span class="legend-dot" style="background:${PALETTE[idx % PALETTE.length]}"></span>
                  <strong>${escapeHtml(c.category)}</strong>
                </span>
              </td>
              <td class="num">${c.count}</td>
              <td class="num">${formatINR(c.shared_amount)}</td>
              <td class="num">${formatINR(c.personal_amount)}</td>
              <td class="num"><strong>${formatINR(c.amount)}</strong></td>
              <td class="num">${c.percentage}%</td>
            </tr>
          `;
        })
        .join("");

      tfoot.innerHTML = `
        <tr>
          <td>Total My Spending</td>
          <td class="num">${totItems}</td>
          <td class="num">${formatINR(totShared)}</td>
          <td class="num">${formatINR(totPersonal)}</td>
          <td class="num">${formatINR(data.total_spending)}</td>
          <td class="num">100%</td>
        </tr>
      `;
    }
  }

  // =========================================================================
  // SETTINGS
  // =========================================================================
  async function loadSettings() {
    state.settings = await api("/api/settings");
  }

  function numOrEmpty(v) {
    return v === null || v === undefined ? "" : String(v);
  }

  async function renderSettingsView() {
    await loadSettings();
    const s = state.settings;
    $("settingOpening").value = numOrEmpty(s.opening_balance);
    $("settingOpeningDate").value = s.opening_balance_date || "";
    $("settingLowBalance").value = numOrEmpty(s.low_balance_alert);
    $("settingBudget").value = numOrEmpty(s.monthly_budget);
    $("settingSharedLimit").value = numOrEmpty(s.shared_limit);
    $("settingExcludeRent").checked = !!s.shared_limit_excludes_rent;
    $("settingSavingsTarget").value = numOrEmpty(s.savings_target);
    $("settingSavingsGoal").value = numOrEmpty(s.savings_goal);
    $("settingAlertEmail").value = s.alert_email || "";
    $("settingEmailOn").checked = !!s.email_alerts_enabled;
    $("emailSetupHint").textContent =
      state.backendMode === "api"
        ? "Get the same alerts by email (needs SMTP set up on Vercel — see README)"
        : "Email needs the Vercel deployment. In-app alerts work everywhere.";

    const limits = s.category_limits || {};
    $("categoryLimitRows").innerHTML = s.categories
      .map(
        (c) => `
        <div class="cat-limit-row">
          <label for="catLimit-${c.id}">${escapeHtml(c.name)}</label>
          <input id="catLimit-${c.id}" type="number" inputmode="decimal" min="0" step="1" class="input"
            data-cat-limit="${escapeHtml(c.name)}" placeholder="No limit" value="${escapeHtml(numOrEmpty(limits[c.name]))}" />
        </div>
      `
      )
      .join("");

    const defaults = s.default_shared_among || [];
    $("settingDefaultMembers").innerHTML = HOUSE_MEMBERS.map((m) => {
      const checked = defaults.includes(m);
      return `
        <label class="member-pill ${checked ? "checked" : ""}">
          <input type="checkbox" data-default-member="${m}" ${checked ? "checked" : ""} style="display:none;" />
          <span>${checked ? "✓ " : ""}${m}</span>
        </label>
      `;
    }).join("");

    $("settingDefaultMembers").querySelectorAll("[data-default-member]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const pill = cb.closest(".member-pill");
        const m = cb.getAttribute("data-default-member");
        pill.classList.toggle("checked", cb.checked);
        pill.querySelector("span").textContent = `${cb.checked ? "✓ " : ""}${m}`;
      });
    });

    $("categoriesList").innerHTML = state.settings.categories
      .map(
        (c) => `
        <span class="cat-tag">
          <span>${escapeHtml(c.name)}</span>
          ${!c.is_default ? `<button class="cat-del" data-del-cat="${c.id}" title="Remove category">✕</button>` : ""}
        </span>
      `
      )
      .join("");

    $("categoriesList").querySelectorAll("[data-del-cat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-cat");
        await api(`/api/categories/${id}`, { method: "DELETE" });
        toast("Category removed");
        renderSettingsView();
      });
    });
  }

  // =========================================================================
  // MONEY: BANK BALANCE, SAVINGS, LIMIT ALERTS & SAVINGS COACH
  // Every amount used here comes from what Kaviya typed in. Nothing is assumed:
  // a limit or goal that is not set simply produces no alert.
  // =========================================================================
  const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function ymLabel(ym, long = false) {
    const [y, m] = ym.split("-").map(Number);
    return `${(long ? MONTH_LONG : MONTH_SHORT)[m - 1]} ${y}`;
  }
  function addMonths(ym, k) {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(y, m - 1 + k, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  function daysInMonth(ym) {
    const [y, m] = ym.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  }
  function prettyDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }
  const isSet = (v) => v !== null && v !== undefined && Number(v) > 0;

  async function refreshMoney() {
    const [settings, income, savings, expenses, settlements] = await Promise.all([
      api("/api/settings"),
      api("/api/income"),
      api("/api/savings"),
      api("/api/expenses"),
      api("/api/settlements"),
    ]);
    state.settings = settings;
    state.money = computeMoney(settings, income.items || [], savings.items || [], expenses.items || [], settlements.items || []);
    updateAlertBadges();
    return state.money;
  }

  function monthStats(ym, s, income, savings, expenses) {
    const out = { ym, income: 0, deposits: 0, withdrawals: 0, saved: 0, spent: 0, shared: 0, sharedForLimit: 0, personal: 0, cats: {}, spendDays: new Set() };
    income.forEach((i) => { if (i.date.slice(0, 7) === ym) out.income += i.amount; });
    savings.forEach((v) => {
      if (v.date.slice(0, 7) !== ym) return;
      if (v.kind === "withdraw") out.withdrawals += v.amount;
      else out.deposits += v.amount;
    });
    out.saved = out.deposits - out.withdrawals;
    expenses.forEach((e) => {
      if (e.date.slice(0, 7) !== ym) return;
      const share = Number(e.my_share) || 0;
      if (share <= 0) return;
      out.spent += share;
      if (e.expense_type === "shared") {
        out.shared += share;
        if (!(s.shared_limit_excludes_rent && e.category === "Rent")) out.sharedForLimit += share;
      } else {
        out.personal += share;
      }
      out.cats[e.category] = (out.cats[e.category] || 0) + share;
      out.spendDays.add(e.date);
    });
    return out;
  }

  function computeMoney(s, income, savings, expenses, settlements) {
    const today = todayISO();
    const ym = today.slice(0, 7);
    const hasOpening = s.opening_balance !== null && s.opening_balance !== undefined;
    const since = s.opening_balance_date || "0000-00-00";

    // Bank balance: opening + income − savings moved out + savings taken back
    //               − bills Kaviya paid herself ± roommate settlements actually paid/received
    const parts = { opening: hasOpening ? Number(s.opening_balance) : 0, income: 0, savedOut: 0, savedBack: 0, paid: 0, settleIn: 0, settleOut: 0 };
    income.forEach((i) => { if (i.date >= since) parts.income += i.amount; });
    savings.forEach((v) => {
      if (v.date < since) return;
      if (v.kind === "withdraw") parts.savedBack += v.amount;
      else parts.savedOut += v.amount;
    });
    expenses.forEach((e) => {
      if (e.date < since) return;
      if (e.expense_type === "personal" || e.paid_by === PRIMARY_USER) parts.paid += Number(e.total_amount) || 0;
    });
    settlements.forEach((st) => {
      const d = st.payment_date;
      if (!d || d < since) return;
      if (st.direction === "receivable" && st.status === "received") parts.settleIn += st.amount;
      if (st.direction === "payable" && st.status === "paid") parts.settleOut += st.amount;
    });
    const balance = parts.opening + parts.income - parts.savedOut + parts.savedBack - parts.paid + parts.settleIn - parts.settleOut;

    const month = monthStats(ym, s, income, savings, expenses);
    const lastMonth = monthStats(addMonths(ym, -1), s, income, savings, expenses);

    // Savings by month (all time)
    const byMonth = {};
    savings.forEach((v) => {
      const k = v.date.slice(0, 7);
      byMonth[k] = byMonth[k] || { deposits: 0, withdrawals: 0 };
      if (v.kind === "withdraw") byMonth[k].withdrawals += v.amount;
      else byMonth[k].deposits += v.amount;
    });
    const savedMonths = Object.keys(byMonth).sort();
    const months = [];
    if (savedMonths.length) {
      for (let k = savedMonths[0]; k <= ym; k = addMonths(k, 1)) months.push(k);
    }
    let running = 0;
    const savingsRows = months.map((k) => {
      const d = byMonth[k] || { deposits: 0, withdrawals: 0 };
      const net = d.deposits - d.withdrawals;
      running += net;
      return { ym: k, deposits: d.deposits, withdrawals: d.withdrawals, net, running };
    });
    const totalSaved = running;
    const avgSaved = savingsRows.length ? totalSaved / savingsRows.length : 0;

    // Target streak: months in a row meeting the target (this month counts once it is met)
    let streak = 0;
    if (isSet(s.savings_target)) {
      const rows = [...savingsRows].reverse();
      let i = 0;
      if (rows[0] && rows[0].ym === ym && rows[0].net < s.savings_target) i = 1;
      for (; i < rows.length && rows[i].net >= s.savings_target; i++) streak++;
    }

    const money = {
      today, ym, hasOpening, since, parts, balance, month, lastMonth, savingsRows, totalSaved, avgSaved, streak,
      income, savings, expenses, settlements, settings: s,
    };
    money.alerts = buildAlerts(money);
    money.coach = buildCoach(money);
    return money;
  }

  function limitAlert(alerts, ym, id, label, used, limit) {
    if (!isSet(limit)) return;
    const pct = used / limit;
    const left = limit - used;
    const pctTxt = Math.round(pct * 100);
    if (pct >= 1) {
      alerts.push({
        key: `${ym}:${id}:100`, level: "danger",
        title: `${label} limit crossed by ${formatINR(-left)}`,
        message: `You've spent ${formatINR(used)} against your ${formatINR(limit)} limit this month. Indha maasam innum venaam — every extra rupee now comes out of your savings.`,
      });
    } else if (pct >= 0.8) {
      alerts.push({
        key: `${ym}:${id}:80`, level: "warn",
        title: `Only ${formatINR(left)} left in your ${label.toLowerCase()} limit`,
        message: `You've used ${pctTxt}% (${formatINR(used)} of ${formatINR(limit)}). Slow down and finish the month within ${formatINR(left)}.`,
      });
    } else if (pct >= 0.5) {
      alerts.push({
        key: `${ym}:${id}:50`, level: "info",
        title: `Balance ${formatINR(left)} only in your ${label.toLowerCase()} limit`,
        message: `Half of your ${formatINR(limit)} limit is used (${formatINR(used)}). Selavu-a kammi pannunga, illa ${formatINR(left)} kulla mudichukonga.`,
      });
    }
  }

  function buildAlerts(m) {
    const s = m.settings;
    const A = [];
    limitAlert(A, m.ym, "shared", "Shared expenses", m.month.sharedForLimit, s.shared_limit);
    limitAlert(A, m.ym, "budget", "Monthly budget", m.month.spent, s.monthly_budget);
    Object.entries(s.category_limits || {}).forEach(([cat, lim]) => {
      const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      limitAlert(A, m.ym, `cat-${slug}`, cat, m.month.cats[cat] || 0, lim);
    });
    if (m.hasOpening && isSet(s.low_balance_alert) && m.balance < s.low_balance_alert) {
      A.push({
        key: `${m.today}:lowbal`, level: "danger",
        title: `Bank balance is low: ${formatINR(m.balance)}`,
        message: `That's below the ${formatINR(s.low_balance_alert)} you set. Pay only what's essential till your next salary.`,
      });
    }
    if (isSet(s.savings_target)) {
      const saved = m.month.saved;
      const day = Number(m.today.slice(8, 10));
      if (saved >= s.savings_target) {
        A.push({
          key: `${m.ym}:savings:done`, level: "good",
          title: "This month's savings target is done",
          message: `You saved ${formatINR(saved)} against your ${formatINR(s.savings_target)} target. Super, Kaviya! Anything more is a bonus.`,
        });
      } else if (day >= 20) {
        const rem = s.savings_target - Math.max(0, saved);
        A.push({
          key: `${m.ym}:savings:pending`, level: "warn",
          title: `${formatINR(rem)} more to reach your savings target`,
          message: `Saved ${formatINR(Math.max(0, saved))} of ${formatINR(s.savings_target)} this month. Move it now before it gets spent — save first, spend later.`,
        });
      }
    }
    const order = { danger: 0, warn: 1, info: 2, good: 3 };
    return A.sort((a, b) => order[a.level] - order[b.level]);
  }

  function buildCoach(m) {
    const s = m.settings;
    const tips = [];
    const day = Number(m.today.slice(8, 10));
    const daysLeft = daysInMonth(m.ym) - day + 1;

    if (!m.hasOpening) {
      tips.push({ tone: "info", text: "Start by entering your bank balance — then every salary, saving and bill keeps it up to date." });
    }
    if (isSet(s.savings_target)) {
      const saved = Math.max(0, m.month.saved);
      if (saved >= s.savings_target) {
        tips.push({ tone: "good", text: `Target hit: ${formatINR(saved)} saved this month. Extra savings now go straight towards your goal.` });
      } else {
        const rem = s.savings_target - saved;
        tips.push({ tone: "warn", text: `${formatINR(rem)} more to reach this month's ${formatINR(s.savings_target)} target. Move it right after salary so it can't be spent.` });
      }
    } else {
      tips.push({ tone: "info", text: "Set a monthly savings target in Settings so I can show how close you are each month." });
    }
    if (m.month.income > 0) {
      const rate = Math.round((m.month.saved / m.month.income) * 100);
      tips.push({ tone: rate >= 20 ? "good" : "info", text: `You've saved ${rate}% of this month's income (${formatINR(Math.max(0, m.month.saved))} of ${formatINR(m.month.income)}).` });
    }
    if (m.streak >= 2) {
      tips.push({ tone: "good", text: `${m.streak} months in a row at or above your savings target. Keep the streak going!` });
    }
    if (isSet(s.savings_goal)) {
      const rem = s.savings_goal - m.totalSaved;
      if (rem <= 0) tips.push({ tone: "good", text: `Goal of ${formatINR(s.savings_goal)} reached. Time to set a bigger one!` });
      else if (m.avgSaved > 0) {
        const eta = addMonths(m.ym, Math.ceil(rem / m.avgSaved));
        tips.push({ tone: "info", text: `At your average of ${formatINR(Math.round(m.avgSaved))}/month you'll reach ${formatINR(s.savings_goal)} around ${ymLabel(eta, true)}.` });
      }
    }
    const top = Object.entries(m.month.cats).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] > 0) {
      const cut = Math.round(top[1] * 0.2);
      tips.push({ tone: "info", text: `${top[0]} is your biggest spend this month (${formatINR(top[1])}). Spending 20% less there keeps ${formatINR(cut)} a month — ${formatINR(cut * 12)} a year.` });
    }
    if (m.lastMonth.spent > 0) {
      const diff = m.month.spent - m.lastMonth.spent;
      tips.push({
        tone: diff > 0 ? "warn" : "good",
        text: diff > 0
          ? `You've already spent ${formatINR(diff)} more than all of last month (${formatINR(m.lastMonth.spent)}).`
          : `So far ${formatINR(-diff)} under last month's total of ${formatINR(m.lastMonth.spent)}.`,
      });
    }
    const noSpend = day - m.month.spendDays.size;
    if (day > 1 && noSpend > 0) {
      tips.push({ tone: "good", text: `${noSpend} no-spend day${noSpend === 1 ? "" : "s"} this month — each one is money that stays with you.` });
    }
    if (isSet(s.monthly_budget)) {
      const left = Math.min(s.monthly_budget - m.month.spent, m.hasOpening ? m.balance : Infinity);
      if (left > 0) tips.push({ tone: "info", text: `Safe to spend: ${formatINR(Math.floor(left / daysLeft))} a day for the next ${daysLeft} day${daysLeft === 1 ? "" : "s"}.` });
    }
    return tips;
  }

  function alertItemHtml(a) {
    const tag = { danger: "Alert", warn: "Warning", info: "Heads up", good: "Well done" }[a.level];
    return `
      <div class="alert-item alert-${a.level}" role="status">
        <span class="alert-dot" aria-hidden="true"></span>
        <div>
          <div class="alert-title"><span class="alert-tag">${tag}</span>${escapeHtml(a.title)}</div>
          <div class="alert-msg">${escapeHtml(a.message)}</div>
        </div>
      </div>`;
  }

  function emptyAlertsHtml() {
    const s = state.settings || {};
    const anySet = isSet(s.shared_limit) || isSet(s.monthly_budget) || isSet(s.savings_target) || isSet(s.low_balance_alert) || Object.keys(s.category_limits || {}).length;
    return anySet
      ? `<div class="empty-state">All good — you're within every limit you set.</div>`
      : `<div class="empty-state">No limits set yet. <button class="btn btn-soft btn-sm" data-goto-inline="settings">Set my limits</button></div>`;
  }

  function bindInlineGoto(root) {
    root.querySelectorAll("[data-goto-inline]").forEach((b) => b.addEventListener("click", () => switchView(b.getAttribute("data-goto-inline"))));
  }

  function updateAlertBadges() {
    const n = (state.money?.alerts || []).filter((a) => a.level !== "good").length;
    [["alertsBadge"], ["topAlertsCount"], ["bnAlertsCount"]].forEach(([id]) => {
      const el = $(id);
      if (!el) return;
      el.textContent = String(n);
      el.classList.toggle("hidden", n === 0);
    });
  }

  function renderMoneyHero() {
    const m = state.money;
    if (!m) return;
    const s = m.settings;
    $("heroBalance").textContent = m.hasOpening ? formatINR(Math.round(m.balance * 100) / 100) : "Not set";
    $("heroBalance").classList.toggle("neg", m.hasOpening && m.balance < 0);
    $("heroBalanceHint").textContent = m.hasOpening
      ? `Opening ${formatINR(s.opening_balance)} on ${prettyDate(s.opening_balance_date || m.today)}`
      : "Enter your bank balance below to start.";
    $("heroIncome").textContent = formatINR(m.month.income);
    $("heroSaved").textContent = formatINR(m.month.saved);
    $("heroSpent").textContent = formatINR(m.month.spent);

    const daysLeft = daysInMonth(m.ym) - Number(m.today.slice(8, 10)) + 1;
    let safe;
    if (!isSet(s.monthly_budget)) safe = "Set a monthly budget in Settings to see how much you can safely spend each day.";
    else {
      const left = Math.min(s.monthly_budget - m.month.spent, m.hasOpening ? m.balance : Infinity);
      safe = left > 0
        ? `Safe to spend: <strong>${formatINR(Math.floor(left / daysLeft))}/day</strong> for the next ${daysLeft} day${daysLeft === 1 ? "" : "s"}`
        : "Budget used up — try no-spend days till month end.";
    }
    $("heroSafe").innerHTML = safe;

    $("onboardingCard").classList.toggle("hidden", m.hasOpening);
    if (!m.hasOpening && !$("openingDate").value) $("openingDate").value = m.today;

    const list = $("dashAlertsList");
    list.innerHTML = m.alerts.length ? m.alerts.slice(0, 4).map(alertItemHtml).join("") : emptyAlertsHtml();
    bindInlineGoto(list);
    $("dashAlertsSub").textContent = m.alerts.length ? `${m.alerts.length} alert${m.alerts.length === 1 ? "" : "s"} for ${ymLabel(m.ym, true)}` : "Based on the limits you set";

    $("coachList").innerHTML = m.coach
      .slice(0, 5)
      .map((t) => `<div class="coach-item coach-${t.tone}">${escapeHtml(t.text)}</div>`)
      .join("");
  }

  function showAlertPopup(a) {
    const tag = { danger: "Alert", warn: "Warning", info: "Heads up", good: "Well done" }[a.level];
    const cls = { danger: "pill-red", warn: "pill-amber", info: "pill-purple", good: "pill-green" }[a.level];
    $("alertModalTag").className = `pill-badge ${cls}`;
    $("alertModalTag").textContent = tag;
    $("alertModalTitle").textContent = a.title;
    $("alertModalMessage").textContent = a.message;
    $("alertModal").classList.remove("hidden");
    $("alertModalOk").focus();
  }

  async function notifyAlerts() {
    const alerts = state.money?.alerts || [];
    for (const a of alerts) {
      if (state.notifiedKeys.has(a.key)) continue;
      state.notifiedKeys.add(a.key);
      try {
        await api("/api/alerts/notify", { method: "POST", body: JSON.stringify(a) });
      } catch (_) {
        // Email is optional — the in-app alert is already showing.
      }
    }
  }

  // Call after anything that changes money. Pops up the most important NEW alert.
  async function afterMoneyChange() {
    const before = new Set((state.money?.alerts || []).map((a) => a.key));
    await refreshMoney();
    const fresh = state.money.alerts.filter((a) => !before.has(a.key));
    if (fresh.length) showAlertPopup(fresh[0]);
    if (state.activeView === "dashboard") renderMoneyHero();
    await notifyAlerts();
  }

  function entryRowHtml({ id, kind, date, title, sub, amount, sign, cls }) {
    return `
      <div class="entry-row">
        <div class="entry-main">
          <strong>${escapeHtml(title)}</strong>
          <div class="exp-sub">${escapeHtml(prettyDate(date))}${sub ? ` • ${escapeHtml(sub)}` : ""}</div>
        </div>
        <strong class="entry-amt ${cls || ""}">${sign}${formatINR(amount)}</strong>
        <button class="btn btn-sm btn-red" data-del-${kind}="${id}" aria-label="Delete entry">Delete</button>
      </div>`;
  }

  // ------------------------------------------------------------ BANK & INCOME
  async function loadBank() {
    const m = await refreshMoney();
    const s = m.settings;
    $("bankBalance").textContent = m.hasOpening ? formatINR(Math.round(m.balance * 100) / 100) : "Not set";
    $("bankBalanceHint").textContent = m.hasOpening
      ? `Since ${prettyDate(s.opening_balance_date || m.today)}`
      : "Set your opening balance in Settings or on the dashboard";
    $("bankIncomeMonth").textContent = formatINR(m.month.income);
    const yr = m.ym.slice(0, 4);
    $("bankIncomeYear").textContent = `${yr}: ${formatINR(m.income.filter((i) => i.date.startsWith(yr)).reduce((t, i) => t + i.amount, 0))}`;
    $("bankSaveRate").textContent = m.month.income > 0 ? `${Math.round((m.month.saved / m.month.income) * 100)}%` : "—";

    const p = m.parts;
    const row = (label, val, sign, color) =>
      `<div class="preview-row"><span>${label}</span><strong style="color:${color}">${sign}${formatINR(val)}</strong></div>`;
    $("bankBreakdown").innerHTML = m.hasOpening
      ? [
          row("Opening balance", p.opening, "", "var(--text)"),
          row("Salary & income", p.income, "+", "var(--green)"),
          row("Moved to savings", p.savedOut, "−", "var(--purple-dark)"),
          row("Taken back from savings", p.savedBack, "+", "var(--green)"),
          row("Bills you paid (full amount)", p.paid, "−", "var(--red)"),
          row("Roommates paid you back", p.settleIn, "+", "var(--green)"),
          row("You paid roommates", p.settleOut, "−", "var(--red)"),
          `<div class="preview-row total-row"><span>Available now</span><strong>${formatINR(Math.round(m.balance * 100) / 100)}</strong></div>`,
        ].join("")
      : `<div class="empty-state">Set your opening bank balance first.</div>`;

    if (!$("incomeDate").value) $("incomeDate").value = m.today;
    updateIncomePreview();

    const list = $("incomeList");
    $("incomeSummary").textContent = `${m.income.length} entr${m.income.length === 1 ? "y" : "ies"} • total ${formatINR(m.income.reduce((t, i) => t + i.amount, 0))}`;
    list.innerHTML = m.income.length
      ? m.income
          .map((i) => entryRowHtml({ id: i.id, kind: "income", date: i.date, title: i.source || "Income", sub: i.notes, amount: i.amount, sign: "+", cls: "pos" }))
          .join("")
      : `<div class="empty-state">No income added yet. Add your salary above when it's credited.</div>`;
    list.querySelectorAll("[data-del-income]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const ok = await confirmDialog("Delete income", "Remove this income entry? Your bank balance will be recalculated.");
        if (!ok) return;
        await api(`/api/income/${btn.getAttribute("data-del-income")}`, { method: "DELETE" });
        toast("Income entry deleted");
        await afterMoneyChange();
        loadBank();
      })
    );
  }

  function updateIncomePreview() {
    const amt = Number($("incomeAmount").value) || 0;
    const sv = Number($("incomeSaveNow").value) || 0;
    const el = $("incomeSavePreview");
    if (!sv) {
      el.textContent = "Nothing goes to savings unless you type an amount.";
      return;
    }
    const after = state.money && state.money.hasOpening ? ` • bank after this ${formatINR(state.money.balance + amt - sv)}` : "";
    el.textContent = `${formatINR(sv)} to savings • ${formatINR(Math.max(0, amt - sv))} left to use${after}`;
  }

  async function submitIncome(e) {
    e.preventDefault();
    const err = $("incomeError");
    err.classList.add("hidden");
    const amount = Number($("incomeAmount").value);
    const saveNow = Number($("incomeSaveNow").value) || 0;
    const date = $("incomeDate").value || todayISO();
    const fail = (msg) => {
      err.textContent = msg;
      err.classList.remove("hidden");
    };
    if (!(amount > 0)) return fail("Type the amount that was credited.");
    if (saveNow < 0) return fail("Savings amount can't be negative.");
    if (saveNow > amount) return fail("The savings amount is more than this income. Check the numbers.");
    const source = $("incomeSource").value;
    try {
      await api("/api/income", {
        method: "POST",
        body: JSON.stringify({ amount, date, source, notes: $("incomeNotes").value.trim() }),
      });
      if (saveNow > 0) {
        await api("/api/savings", {
          method: "POST",
          body: JSON.stringify({ amount: saveNow, date, kind: "deposit", notes: `From ${source.toLowerCase()}` }),
        });
      }
    } catch (ex) {
      return fail(ex.message);
    }
    $("incomeForm").reset();
    $("incomeDate").value = todayISO();
    toast(saveNow > 0 ? `${source} added and ${formatINR(saveNow)} moved to savings` : `${source} added to your bank balance`);
    await afterMoneyChange();
    loadBank();
  }

  // ------------------------------------------------------------ SAVINGS
  async function loadSavings() {
    const m = await refreshMoney();
    const s = m.settings;
    $("savTotal").textContent = formatINR(m.totalSaved);
    $("savTotalHint").textContent = m.savingsRows.length ? `Since ${ymLabel(m.savingsRows[0].ym, true)}` : "Add your first saving below";
    $("savMonth").textContent = formatINR(m.month.saved);
    $("savMonthHint").textContent = isSet(s.savings_target)
      ? m.month.saved >= s.savings_target
        ? `Target ${formatINR(s.savings_target)} reached`
        : `${formatINR(s.savings_target - Math.max(0, m.month.saved))} more to reach ${formatINR(s.savings_target)}`
      : "Set a monthly target in Settings";
    $("savAvg").textContent = formatINR(Math.round(m.avgSaved));
    $("savAvgHint").textContent = m.savingsRows.length ? `Over ${m.savingsRows.length} month${m.savingsRows.length === 1 ? "" : "s"}` : "Across months you saved";
    $("savStreak").textContent = isSet(s.savings_target) ? `${m.streak} month${m.streak === 1 ? "" : "s"}` : "—";
    $("savStreakHint").textContent = isSet(s.savings_target) ? "In a row at or above your target" : "Needs a monthly target";

    if (isSet(s.savings_goal)) {
      const pct = Math.max(0, Math.min(100, (m.totalSaved / s.savings_goal) * 100));
      const rem = s.savings_goal - m.totalSaved;
      const eta = rem > 0 && m.avgSaved > 0 ? ymLabel(addMonths(m.ym, Math.ceil(rem / m.avgSaved)), true) : null;
      $("goalSub").textContent = `Goal: ${formatINR(s.savings_goal)}`;
      $("goalBody").innerHTML = `
        <div class="budget-header"><span>${formatINR(m.totalSaved)} saved</span><strong>${Math.round(pct)}%</strong></div>
        <div class="progress-track goal-track"><div class="progress-fill goal-fill" style="width:${pct}%"></div></div>
        <p class="muted" style="margin:10px 0 0;">${
          rem <= 0 ? "Goal reached — time to dream bigger!" : eta ? `${formatINR(rem)} to go. At your monthly average you'll get there around <strong>${eta}</strong>.` : `${formatINR(rem)} to go.`
        }</p>`;
    } else {
      $("goalSub").textContent = "You choose the goal in Settings";
      $("goalBody").innerHTML = `<div class="empty-state">No goal yet — ₹1 lakh, ₹2 lakh, whatever you decide. Set it in Settings.</div>`;
    }

    const last12 = m.savingsRows.slice(-12);
    renderSavingsChart(
      $("savChart"),
      last12.map((r) => ({ label: ymLabel(r.ym).split(" ")[0], full: ymLabel(r.ym, true), value: r.net })),
      isSet(s.savings_target) ? s.savings_target : null
    );

    $("savMonthBody").innerHTML = m.savingsRows.length
      ? [...m.savingsRows]
          .reverse()
          .map((r) => {
            const tgt = isSet(s.savings_target)
              ? r.net >= s.savings_target
                ? `<span class="pill-badge pill-green">Met</span>`
                : r.ym === m.ym
                ? `<span class="pill-badge pill-amber">${formatINR(s.savings_target - r.net)} to go</span>`
                : `<span class="pill-badge pill-red">Missed</span>`
              : `<span class="muted">—</span>`;
            return `<tr>
              <td><strong>${ymLabel(r.ym)}</strong></td>
              <td class="num">${formatINR(r.deposits)}</td>
              <td class="num">${r.withdrawals ? formatINR(r.withdrawals) : "—"}</td>
              <td class="num"><strong style="color:${r.net < 0 ? "var(--red)" : "var(--green)"}">${formatINR(r.net)}</strong></td>
              <td>${tgt}</td>
              <td class="num">${formatINR(r.running)}</td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="6"><div class="empty-state">No savings yet. Add what you saved this month.</div></td></tr>`;

    if (!$("savDate").value) $("savDate").value = m.today;
    const list = $("savEntryList");
    list.innerHTML = m.savings.length
      ? m.savings
          .map((v) =>
            entryRowHtml({
              id: v.id, kind: "savings", date: v.date,
              title: v.kind === "withdraw" ? "Taken out of savings" : "Added to savings",
              sub: v.notes, amount: v.amount, sign: v.kind === "withdraw" ? "−" : "+", cls: v.kind === "withdraw" ? "neg" : "pos",
            })
          )
          .join("")
      : `<div class="empty-state">Nothing here yet.</div>`;
    list.querySelectorAll("[data-del-savings]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const ok = await confirmDialog("Delete savings entry", "Remove this entry? Your savings and bank balance will be recalculated.");
        if (!ok) return;
        await api(`/api/savings/${btn.getAttribute("data-del-savings")}`, { method: "DELETE" });
        toast("Savings entry deleted");
        await afterMoneyChange();
        loadSavings();
      })
    );
  }

  async function submitSavings(e) {
    e.preventDefault();
    const err = $("savError");
    err.classList.add("hidden");
    const amount = Number($("savAmount").value);
    if (!(amount > 0)) {
      err.textContent = "Type how much you saved.";
      err.classList.remove("hidden");
      return;
    }
    try {
      await api("/api/savings", {
        method: "POST",
        body: JSON.stringify({ amount, date: $("savDate").value || todayISO(), kind: state.savKind, notes: $("savNotes").value.trim() }),
      });
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove("hidden");
      return;
    }
    $("savingsForm").reset();
    $("savDate").value = todayISO();
    toast(state.savKind === "withdraw" ? `${formatINR(amount)} taken out of savings` : `${formatINR(amount)} added to savings`);
    await afterMoneyChange();
    loadSavings();
  }

  // ------------------------------------------------------------ ALERTS
  async function loadAlerts() {
    const m = await refreshMoney();
    const list = $("alertsNowList");
    list.innerHTML = m.alerts.length ? m.alerts.map(alertItemHtml).join("") : emptyAlertsHtml();
    bindInlineGoto(list);

    let log = { items: [], email_ready: false };
    try {
      log = await api("/api/alerts/log");
    } catch (_) {}
    const s = m.settings;
    $("emailStatusText").textContent = !s.email_alerts_enabled
      ? "Email alerts are off. Turn them on in Settings → Email alerts."
      : state.backendMode !== "api"
      ? "Email needs the Vercel deployment (Python API). In-app alerts still work."
      : log.email_ready
      ? `Emails go to ${s.alert_email}. Each alert is emailed once.`
      : "Email is on, but SMTP is not set up on Vercel yet (see README).";
    $("alertLogBody").innerHTML = (log.items || []).length
      ? log.items
          .map(
            (r) => `<tr>
              <td>${escapeHtml(String(r.created_at || "").slice(0, 10))}</td>
              <td><strong>${escapeHtml(r.title)}</strong><div class="exp-sub">${escapeHtml(r.message)}</div></td>
              <td>${r.emailed ? '<span class="pill-badge pill-green">Sent</span>' : '<span class="pill-badge pill-neutral">In app only</span>'}</td>
            </tr>`
          )
          .join("")
      : `<tr><td colspan="3"><div class="empty-state">No alerts yet.</div></td></tr>`;
  }

  // =========================================================================
  // EVENT WIRING & BOOTSTRAP
  // =========================================================================
  function wireEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.getAttribute("data-goto")));
    });

    $("quickAddBtn").addEventListener("click", () => switchView("add-expense"));
    $("cardPendingPay").addEventListener("click", () => {
      state.settleFilter.direction = "payable";
      state.settleFilter.status = "pending";
      switchView("settlements");
    });
    $("cardOthersOwe").addEventListener("click", () => {
      state.settleFilter.direction = "receivable";
      state.settleFilter.status = "pending";
      switchView("settlements");
    });

    $("openSidebarBtn").addEventListener("click", openSidebar);
    $("closeSidebarBtn").addEventListener("click", closeSidebar);
    $("sidebarBackdrop").addEventListener("click", closeSidebar);
    $("closeEditModal").addEventListener("click", () => $("editModal").classList.add("hidden"));

    // Quick preset chips on Add Expense
    document.querySelectorAll(".preset-chips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (addFormController) {
          addFormController.setPreset(chip.dataset.preset, chip.dataset.cat);
        }
      });
    });

    // Dashboard filters
    $("dashYear").addEventListener("change", (e) => {
      state.dashFilter.year = e.target.value;
      loadDashboard();
    });
    $("dashMonth").addEventListener("change", (e) => {
      state.dashFilter.month = e.target.value;
      loadDashboard();
    });

    // History filters
    $("histYear").addEventListener("change", (e) => {
      state.histFilter.year = e.target.value;
      loadHistory();
    });
    $("histMonth").addEventListener("change", (e) => {
      state.histFilter.month = e.target.value;
      loadHistory();
    });
    $("histCategory").addEventListener("change", (e) => {
      state.histFilter.category = e.target.value;
      loadHistory();
    });
    $("histPaidBy").addEventListener("change", (e) => {
      state.histFilter.paid_by = e.target.value;
      loadHistory();
    });
    $("histType").addEventListener("change", (e) => {
      state.histFilter.expense_type = e.target.value;
      loadHistory();
    });
    let searchTimer = null;
    $("histSearch").addEventListener("input", (e) => {
      state.histFilter.search = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadHistory, 220);
    });

    // Settlements filters
    $("settleYear").addEventListener("change", (e) => {
      state.settleFilter.year = e.target.value;
      loadSettlements();
    });
    $("settleMonth").addEventListener("change", (e) => {
      state.settleFilter.month = e.target.value;
      loadSettlements();
    });
    $("settleDirection").addEventListener("change", (e) => {
      state.settleFilter.direction = e.target.value;
      loadSettlements();
    });
    $("settleStatus").addEventListener("change", (e) => {
      state.settleFilter.status = e.target.value;
      loadSettlements();
    });
    $("settleMember").addEventListener("change", (e) => {
      state.settleFilter.member = e.target.value;
      loadSettlements();
    });

    // Analytics filters
    $("anaYear").addEventListener("change", (e) => {
      state.anaFilter.year = e.target.value;
      loadAnalytics();
    });
    $("anaMonth").addEventListener("change", (e) => {
      state.anaFilter.month = e.target.value;
      loadAnalytics();
    });

    // Settings
    $("settingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const num = (id) => {
        const raw = $(id).value.trim();
        if (raw === "") return null;
        const v = Number(raw);
        return Number.isFinite(v) ? v : null;
      };
      const selected = Array.from(
        $("settingDefaultMembers").querySelectorAll("[data-default-member]:checked")
      ).map((el) => el.getAttribute("data-default-member"));
      if (!selected.length) {
        toast("Select at least one default member", "error");
        return;
      }
      const opening = num("settingOpening");
      let openingDate = $("settingOpeningDate").value || null;
      if (opening !== null && !openingDate) openingDate = todayISO();
      const email = $("settingAlertEmail").value.trim() || null;
      const emailOn = $("settingEmailOn").checked;
      if (emailOn && !email) {
        toast("Type the email address for alerts first", "error");
        return;
      }
      const categoryLimits = {};
      document.querySelectorAll("[data-cat-limit]").forEach((inp) => {
        const v = Number(inp.value);
        if (inp.value.trim() !== "" && v > 0) categoryLimits[inp.getAttribute("data-cat-limit")] = v;
      });
      try {
        await api("/api/settings", {
          method: "PUT",
          body: JSON.stringify({
            opening_balance: opening,
            opening_balance_date: opening === null ? null : openingDate,
            low_balance_alert: num("settingLowBalance"),
            monthly_budget: num("settingBudget"),
            shared_limit: num("settingSharedLimit"),
            shared_limit_excludes_rent: $("settingExcludeRent").checked,
            savings_target: num("settingSavingsTarget"),
            savings_goal: num("settingSavingsGoal"),
            category_limits: categoryLimits,
            alert_email: email,
            email_alerts_enabled: emailOn,
            default_shared_among: selected,
          }),
        });
      } catch (err) {
        toast(err.message, "error");
        return;
      }
      await loadSettings();
      await afterMoneyChange();
      $("settingsSavedText").textContent = `Saved at ${new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
      toast("Your settings are saved");
    });

    $("testEmailBtn").addEventListener("click", async () => {
      try {
        const res = await api("/api/alerts/test", { method: "POST" });
        toast(`Test email sent to ${res.to}`);
      } catch (err) {
        toast(err.message, "error");
      }
    });

    $("addCategoryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("newCategoryInput").value.trim();
      if (!name) return;
      try {
        await api("/api/categories", { method: "POST", body: JSON.stringify({ name }) });
        $("newCategoryInput").value = "";
        toast(`Category "${name}" added`);
        renderSettingsView();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    $("clearDataBtn").addEventListener("click", async () => {
      const ok = await confirmDialog(
        "Delete all data",
        "This permanently deletes every expense, settlement, income and savings entry. Your settings stay. Are you sure?"
      );
      if (!ok) return;
      await api("/api/data/clear", { method: "POST" });
      toast("All expenses, income and savings deleted");
      await Promise.all([refreshBadge(), loadDashboard()]);
    });

    // Money features
    document.querySelectorAll("[data-open-income]").forEach((b) => b.addEventListener("click", () => switchView("bank")));
    document.querySelectorAll("[data-open-savings]").forEach((b) => b.addEventListener("click", () => switchView("savings")));
    $("topAlertsBtn").addEventListener("click", () => switchView("alerts"));
    $("bnMenuBtn").addEventListener("click", openSidebar);
    document.querySelectorAll(".bn-item[data-view], .bn-add").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    $("alertModalOk").addEventListener("click", () => $("alertModal").classList.add("hidden"));

    $("openingForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = Number($("openingAmount").value);
      if ($("openingAmount").value.trim() === "" || !Number.isFinite(amount)) {
        toast("Type your bank balance", "error");
        return;
      }
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ opening_balance: amount, opening_balance_date: $("openingDate").value || todayISO() }),
      });
      toast("Bank balance saved");
      await loadSettings();
      await afterMoneyChange();
      renderMoneyHero();
    });

    $("incomeAmount").addEventListener("input", updateIncomePreview);
    $("incomeSaveNow").addEventListener("input", updateIncomePreview);
    $("incomeForm").addEventListener("submit", submitIncome);

    $("savKindSeg").querySelectorAll("[data-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.savKind = btn.dataset.kind;
        $("savKindSeg").querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    $("savingsForm").addEventListener("submit", submitSavings);
  }

  async function init() {
    wireEvents();
    window.addEventListener("unhandledrejection", (e) => {
      const msg = e.reason && e.reason.message ? e.reason.message : "Something went wrong";
      toast(msg, "error");
    });
    await detectBackendMode();
    if (state.backendMode === "supabase" && window.SupabaseExpenseStore && !window.SupabaseExpenseStore.isConfigured()) {
      showConnectionNotice(
        "Connect your database first",
        "Open static/config.js and paste your Supabase Project URL and publishable key, or deploy on Vercel with SUPABASE_URL and SUPABASE_KEY set. See README.md."
      );
      return;
    }
    try {
      await loadSettings();
      await Promise.all([loadDashboard(), refreshBadge()]);
      await notifyAlerts();
    } catch (err) {
      showConnectionNotice("Couldn't load your data", err.message);
    }
  }

  function showConnectionNotice(title, message) {
    const el = $("connectionNotice");
    el.innerHTML = `<strong>${escapeHtml(title)}</strong><p class="muted" style="margin:4px 0 0;">${escapeHtml(message)}</p>`;
    el.classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
