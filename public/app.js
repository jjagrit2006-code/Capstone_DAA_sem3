(function () {
  const VIEW_TITLES = {
    dispatch: "Live Dispatch",
    inspector: "Algorithm Studio",
    benchmark: "Benchmark Lab",
    history: "History & JSON",
  };

  const state = {
    datasets: [],
    currentDatasetId: "small_dataset",
    scenario: null,
    plan: null,
    useTwoOpt: false,
    manifestFilter: "all",
    searchQuery: "",
    editingParcelId: null,
    selectedEdgeIndex: null,
    benchmarkReport: null,
    history: [],
    debounceTimer: null,
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  let graphView = null;

  function showToast(msg, type = "info") {
    const container = $("#toast-container");
    const toast = document.createElement("div");
    toast.className = `toast-msg ${type}`;
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }

  function setEngineStatus(busy, text) {
    const pill = $("#engine-status");
    const label = $("#engine-status-text");
    pill.classList.toggle("busy", busy);
    label.textContent = text;
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // Theme
  function initTheme() {
    const saved = localStorage.getItem("courierflow_theme") || "light";
    document.documentElement.setAttribute("data-theme", saved);
    updateThemeIcon(saved);
  }

  function updateThemeIcon(theme) {
    const icon = $("#theme-icon");
    if (theme === "dark") {
      icon.innerHTML =
        '<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>';
    } else {
      icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />';
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("courierflow_theme", next);
    updateThemeIcon(next);
  }

  // Navigation
  function switchTab(tabName) {
    $$(".nav-item[data-tab]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.tab === tabName)
    );
    $$(".view-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
    $("#view-heading").textContent = VIEW_TITLES[tabName] || "CourierFlow";
    $("#sidebar").classList.remove("mobile-open");

    if (tabName === "benchmark" && !state.benchmarkReport) {
      runBenchmarkExperiment();
    }
    if (tabName === "history") {
      loadHistory();
    }
  }

  // Datasets
  async function refreshDatasetList() {
    const { datasets } = await api("/api/datasets");
    state.datasets = datasets;
    const select = $("#dataset-select");
    select.innerHTML = "";
    datasets.forEach((ds) => {
      const opt = document.createElement("option");
      opt.value = ds.id;
      opt.textContent = `${ds.id.replace(/_/g, " ")} (${ds.node_count}N · ${ds.parcel_count}P)`;
      select.appendChild(opt);
    });
    if (datasets.some((d) => d.id === state.currentDatasetId)) {
      select.value = state.currentDatasetId;
    } else if (datasets.length > 0) {
      state.currentDatasetId = datasets[0].id;
      select.value = state.currentDatasetId;
    }
  }

  async function loadDataset(id) {
    setEngineStatus(true, "Loading...");
    try {
      const data = await api(`/api/datasets/${encodeURIComponent(id)}`);
      state.currentDatasetId = id;
      state.scenario = {
        description: data.description,
        depot: data.depot,
        capacity_kg: Number(data.capacity_kg),
        nodes: data.nodes,
        edges: data.edges,
        parcels: data.parcels,
      };
      state.selectedEdgeIndex = null;
      $("#edge-editor-bar").classList.add("hidden");
      syncCapacityControls(state.scenario.capacity_kg);
      populateNodeSelects();
      await recomputePlan({ forceRelayout: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setEngineStatus(false, "Engine Ready");
    }
  }

  function syncCapacityControls(cap) {
    const val = Math.max(1, Math.floor(Number(cap) || 15));
    $("#capacity-input").value = val;
    const slider = $("#capacity-slider");
    slider.max = Math.max(80, val + 20);
    slider.value = val;
    $$(".preset-chips .chip[data-cap]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.cap) === val);
    });
  }

  function populateNodeSelects() {
    if (!state.scenario) return;
    const nodes = state.scenario.nodes;
    const nonDepot = nodes.filter((n) => n !== state.scenario.depot);
    const destChoices = nonDepot.length > 0 ? nonDepot : nodes;

    const pDest = $("#p-dest");
    const prevDest = pDest.value;
    pDest.innerHTML = destChoices.map((n) => `<option value="${n}">${n}</option>`).join("");
    if (destChoices.includes(prevDest)) pDest.value = prevDest;

    const allOpts = nodes.map((n) => `<option value="${n}">${n}</option>`).join("");
    $("#new-node-connect").innerHTML = allOpts;
    $("#edge-from").innerHTML = allOpts;
    $("#edge-to").innerHTML = allOpts;
    if (nodes.length > 1) $("#edge-to").selectedIndex = 1;
  }

  async function recomputePlan({ forceRelayout = false, saveToHistory = false } = {}) {
    if (!state.scenario) return;
    setEngineStatus(true, "Optimizing...");
    try {
      const payload = {
        ...state.scenario,
        dataset_id: state.currentDatasetId,
        scenario_name: state.scenario.description,
        save_to_history: saveToHistory,
      };
      const plan = await api("/api/plan", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.plan = plan;
      renderAll(forceRelayout);
      if (saveToHistory) {
        showToast("Dispatch snapshot saved to history", "success");
        loadHistory();
      }
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setEngineStatus(false, "Engine Ready");
    }
  }

  function renderAll(forceRelayout = false) {
    if (!state.scenario || !state.plan) return;
    renderKPIs();
    renderGraph(forceRelayout);
    renderManifest();
    renderInspector();
    renderJsonEditor();
  }

  function renderKPIs() {
    const plan = state.plan;
    const sc = state.scenario;
    const activeRoute = state.useTwoOpt && plan.two_opt ? plan.two_opt : null;
    const routeCost = activeRoute ? activeRoute.totalCost : plan.total_route_cost;
    const routeNodes = activeRoute ? activeRoute.route : plan.route_nodes;
    const legsCount = activeRoute ? activeRoute.routeLegs.length : plan.route_legs.length;

    $("#scenario-desc").textContent = sc.description || state.currentDatasetId;

    $("#time-sort").textContent = `${plan.timings_ms.merge_sort_ms.toFixed(3)} ms`;
    $("#time-dp").textContent = `${plan.timings_ms.knapsack_dp_ms.toFixed(3)} ms`;
    $("#time-route").textContent = `${plan.timings_ms.routing_ms.toFixed(3)} ms`;
    $("#time-total").textContent = `${plan.timings_ms.total_ms.toFixed(3)} ms`;

    $("#kpi-value").textContent = plan.max_dp_value;
    $("#kpi-selected-badge").textContent = `${plan.selected_parcels.length} / ${sc.parcels.length} loaded`;
    const density = plan.total_weight_kg > 0 ? (plan.max_dp_value / plan.total_weight_kg).toFixed(1) : "0.0";
    $("#kpi-value-density").textContent = `${density} pts/kg`;

    $("#kpi-weight").textContent = `${plan.total_weight_kg} / ${sc.capacity_kg} kg`;
    $("#kpi-cap-pct").textContent = `${plan.capacity_utilization_pct}%`;
    const slack = Math.max(0, sc.capacity_kg - plan.total_weight_kg);
    $("#kpi-slack").textContent = `${slack} kg free`;
    $("#kpi-weight-bar").style.width = `${Math.min(100, plan.capacity_utilization_pct)}%`;

    $("#kpi-route-cost").textContent = `${routeCost.toFixed(1)} mins`;
    $("#kpi-stops-count").textContent = `${legsCount} legs`;
    $("#kpi-route-preview").textContent =
      routeNodes.length > 7
        ? `${routeNodes.slice(0, 3).join(" → ")} → … → ${routeNodes[routeNodes.length - 1]}`
        : routeNodes.join(" → ");

    const twoOptBadge = $("#kpi-twoopt-badge");
    if (plan.two_opt && plan.two_opt.savings > 0) {
      twoOptBadge.className = "pill pill-emerald";
      twoOptBadge.textContent = state.useTwoOpt
        ? `2-Opt (−${plan.two_opt.savings}m)`
        : `2-Opt saves ${plan.two_opt.savings}m`;
    } else {
      twoOptBadge.className = "pill pill-muted";
      twoOptBadge.textContent = state.useTwoOpt ? "2-Opt Active" : "NN-TSP";
    }

    $("#kpi-total-ms").textContent = `${plan.timings_ms.total_ms.toFixed(3)} ms`;
    $("#kpi-graph-scale").textContent = `${sc.nodes.length}V · ${sc.edges.length}E`;
    $("#kpi-comparisons").textContent = `${plan.merge_sort_meta.comparisons} cmp`;
  }

  function renderGraph(forceRelayout = false) {
    graphView.render(
      {
        scenario: state.scenario,
        plan: state.plan,
        useTwoOpt: state.useTwoOpt,
        selectedEdgeIndex: state.selectedEdgeIndex,
      },
      forceRelayout
    );
    renderRoutePills(0);
  }

  function renderRoutePills(activeStopIdx = 0) {
    const plan = state.plan;
    if (!plan) return;
    const activeRoute = state.useTwoOpt && plan.two_opt ? plan.two_opt : null;
    const routeNodes = activeRoute ? activeRoute.route : plan.route_nodes;
    const depot = state.scenario.depot;
    const container = $("#route-pills");

    if (routeNodes.length > 14) {
      container.innerHTML = `<span class="stop-chip is-depot">${depot}</span>
        <span class="metric-meta mono">${routeNodes.length - 2} scheduled stops</span>
        <span class="stop-chip is-depot">${depot}</span>`;
      return;
    }

    container.innerHTML = routeNodes
      .map((nd, idx) => {
        const cls =
          idx === activeStopIdx && activeStopIdx > 0
            ? "stop-chip is-current"
            : nd === depot
            ? "stop-chip is-depot"
            : "stop-chip";
        const arrow = idx < routeNodes.length - 1 ? '<span style="color:var(--text-tertiary)">→</span>' : "";
        return `<span class="${cls}">${nd}</span>${arrow}`;
      })
      .join("");
  }

  function renderManifest() {
    const plan = state.plan;
    const selectedIds = new Set(plan.selected_parcels.map((p) => p.parcel_id));
    const q = state.searchQuery.trim().toLowerCase();

    let items = plan.sorted_parcels;
    if (state.manifestFilter === "selected") {
      items = items.filter((p) => selectedIds.has(p.parcel_id));
    } else if (state.manifestFilter === "rejected") {
      items = items.filter((p) => !selectedIds.has(p.parcel_id));
    }
    if (q) {
      items = items.filter(
        (p) =>
          p.parcel_id.toLowerCase().includes(q) ||
          p.destination.toLowerCase().includes(q)
      );
    }

    const total = plan.sorted_parcels.length;
    const loaded = plan.selected_parcels.length;
    $$("#manifest-filter-group .seg-btn").forEach((btn) => {
      const f = btn.dataset.filter;
      if (f === "all") btn.textContent = `All (${total})`;
      if (f === "selected") btn.textContent = `Loaded (${loaded})`;
      if (f === "rejected") btn.textContent = `Skipped (${total - loaded})`;
      btn.classList.toggle("active", f === state.manifestFilter);
    });

    const listEl = $("#parcel-list");
    if (items.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;padding:28px;color:var(--text-tertiary)">No parcels match your filter.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map((p) => {
        const isSel = selectedIds.has(p.parcel_id);
        const prioClass = p.priority >= 9 ? "pill-rose" : p.priority >= 7 ? "pill-amber" : "pill-accent";
        const ratio = p.weight_kg > 0 ? (p.value / p.weight_kg).toFixed(1) : p.value;

        return `
          <div class="parcel-row ${isSel ? "is-loaded" : "is-skipped"}">
            <div class="parcel-row-info">
              <div class="parcel-row-top">
                <span class="mono" style="font-weight:700">${p.parcel_id}</span>
                <span class="pill ${isSel ? "pill-emerald" : "pill-muted"}">${isSel ? "Loaded" : "Skipped"}</span>
                <span class="pill ${prioClass}">P${p.priority}</span>
                <span class="pill pill-muted">${p.destination}</span>
              </div>
              <div class="parcel-row-sub mono">
                <span>${p.weight_kg} kg</span>
                <span>Val ${p.value}</span>
                <span>${ratio} pts/kg</span>
                <span>Due ${p.deadline_hr}h</span>
              </div>
            </div>
            <div class="parcel-row-actions">
              <button class="btn btn-ghost btn-sm" data-edit-parcel="${p.parcel_id}">Edit</button>
              <button class="btn btn-ghost btn-icon-sm" data-del-parcel="${p.parcel_id}" style="color:var(--rose)" title="Remove parcel">×</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderInspector() {
    const plan = state.plan;
    const sc = state.scenario;
    const selectedIds = new Set(plan.selected_parcels.map((p) => p.parcel_id));
    const origIndexMap = new Map(sc.parcels.map((p, i) => [p.parcel_id, i]));

    $("#insp-time-sort").textContent = `${plan.timings_ms.merge_sort_ms.toFixed(4)} ms`;
    $("#insp-time-dp").textContent = `${plan.timings_ms.knapsack_dp_ms.toFixed(4)} ms`;
    $("#insp-time-route").textContent = `${plan.timings_ms.routing_ms.toFixed(4)} ms`;

    $("#mergesort-stats").textContent = `${plan.merge_sort_meta.comparisons} comparisons · ${plan.merge_sort_meta.merges} merge steps`;
    $("#dp-stats").textContent = `${plan.total_weight_kg} / ${sc.capacity_kg} kg · Max Value ${plan.max_dp_value}`;
    $("#route-stats").textContent = `${plan.total_route_cost.toFixed(1)} mins across ${plan.route_legs.length} legs`;

    $("#mergesort-tbody").innerHTML = plan.sorted_parcels
      .slice(0, 60)
      .map((p, idx) => {
        const origIdx = origIndexMap.get(p.parcel_id) ?? idx;
        const shift = origIdx - idx;
        const shiftBadge =
          shift > 0
            ? `<span class="pill pill-emerald">↑${shift}</span>`
            : shift < 0
            ? `<span class="pill pill-amber">↓${Math.abs(shift)}</span>`
            : `<span class="pill pill-muted">=</span>`;
        const isSel = selectedIds.has(p.parcel_id);
        return `
          <tr>
            <td class="mono">#${idx + 1}</td>
            <td>${shiftBadge}</td>
            <td class="mono"><strong>${p.parcel_id}</strong></td>
            <td>${p.destination}</td>
            <td class="mono">${p.priority}</td>
            <td class="mono">${p.deadline_hr}h</td>
            <td class="mono">${p.weight_kg}kg / ${p.value}</td>
            <td><span class="pill ${isSel ? "pill-emerald" : "pill-muted"}">${isSel ? "Selected" : "Skipped"}</span></td>
          </tr>
        `;
      })
      .join("");

    const activeRoute = state.useTwoOpt && plan.two_opt ? plan.two_opt : null;
    const legs = activeRoute ? activeRoute.routeLegs : plan.route_legs;
    const nnCost = plan.total_route_cost;
    const twoOptCost = plan.two_opt ? plan.two_opt.totalCost : nnCost;
    const savings = plan.two_opt ? plan.two_opt.savings : 0;

    const twoOptBadge = $("#twoopt-comparison-badge");
    if (savings > 0) {
      twoOptBadge.className = "pill pill-emerald mono";
      twoOptBadge.textContent = `2-Opt saves ${savings}m`;
    } else {
      twoOptBadge.className = "pill pill-muted mono";
      twoOptBadge.textContent = "NN-TSP optimal";
    }

    $("#twoopt-summary-box").innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12.5px">
        <div>
          <div class="metric-meta">Baseline NN-TSP</div>
          <strong class="mono">${nnCost.toFixed(1)} mins</strong>
        </div>
        <div>
          <div class="metric-meta">2-Opt Refined TSP</div>
          <strong class="mono" style="color:var(--emerald)">${twoOptCost.toFixed(1)} mins</strong>
        </div>
        <div>
          <div class="metric-meta">Map Preview Mode</div>
          <strong>${state.useTwoOpt ? "2-Opt Refined" : "Baseline NN-TSP"}</strong>
        </div>
      </div>
    `;

    let cum = 0;
    $("#legs-tbody").innerHTML = legs
      .map((leg, i) => {
        cum += leg.cost;
        return `
          <tr>
            <td class="mono">${i + 1}</td>
            <td><strong>${leg.from}</strong> → <strong>${leg.to}</strong></td>
            <td class="mono">${(leg.pathNodes || [leg.from, leg.to]).join(" → ")}</td>
            <td class="mono">${leg.cost.toFixed(1)}m</td>
            <td class="mono"><strong>${cum.toFixed(1)}m</strong></td>
          </tr>
        `;
      })
      .join("");

    renderDpMatrix();
  }

  function renderDpMatrix() {
    const plan = state.plan;
    const container = $("#dp-matrix-container");
    const bar = $("#dp-recurrence-bar");
    const dp = plan.dp_table;

    if (!dp) {
      bar.textContent = `DP table exceeds 3,200 cells (${plan.sorted_parcels.length + 1} × ${state.scenario.capacity_kg + 1}). Showing optimal backtrack decisions:`;
      container.innerHTML = `
        <table class="clean-table">
          <thead>
            <tr><th>Item i</th><th>Parcel ID</th><th>Remaining W</th><th>Decision</th><th>DP Value</th></tr>
          </thead>
          <tbody>
            ${plan.dp_backtrack_steps
              .map(
                (s) => `
              <tr>
                <td class="mono">${s.i}</td>
                <td class="mono"><strong>${s.parcel_id}</strong></td>
                <td class="mono">${s.w} kg</td>
                <td><span class="pill ${s.taken ? "pill-emerald" : "pill-amber"}">${s.taken ? "Taken" : "Skipped"}</span></td>
                <td class="mono">${s.value_at_cell}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      return;
    }

    const items = plan.sorted_parcels;
    const W = state.scenario.capacity_kg;
    const maxVal = Math.max(1, plan.max_dp_value);
    const btMap = new Map();
    plan.dp_backtrack_steps.forEach((s) => {
      btMap.set(`${s.i}:${s.w}`, s.taken ? "bt-taken" : "bt-skip");
    });

    let html = `<table class="dp-grid"><thead><tr><th>Item i \\ Cap w</th>`;
    for (let w = 0; w <= W; w++) html += `<th>${w}</th>`;
    html += `</tr></thead><tbody>`;

    for (let i = 0; i <= items.length; i++) {
      const p = i > 0 ? items[i - 1] : null;
      const rowLabel = i === 0 ? "0 · Empty" : `${i} · ${p.parcel_id} (${p.weight_kg}kg, ${p.value})`;
      html += `<tr><td class="dp-sticky-col">${rowLabel}</td>`;
      for (let w = 0; w <= W; w++) {
        const key = `${i}:${w}`;
        const cellVal = dp[i][w];
        const heat = (cellVal / maxVal) * 0.12;
        let cls = "dp-cell";
        if (i === items.length && w === W) cls += " dp-final";
        else if (btMap.has(key)) cls += ` ${btMap.get(key)}`;
        const style = cellVal > 0 ? `background: rgba(37, 99, 235, ${heat.toFixed(3)})` : "";
        html += `<td class="${cls}" style="${style}" data-i="${i}" data-w="${w}">${cellVal}</td>`;
      }
      html += `</tr>`;
    }
    html += `</tbody></table>`;
    container.innerHTML = html;

    container.querySelectorAll(".dp-cell").forEach((cell) => {
      cell.addEventListener("mouseenter", () => {
        const i = Number(cell.dataset.i);
        const w = Number(cell.dataset.w);
        if (i === 0) {
          bar.textContent = `dp[0][${w}] = 0 (Base case: 0 items considered)`;
          return;
        }
        const item = items[i - 1];
        const skipVal = dp[i - 1][w];
        if (item.weight_kg > w) {
          bar.textContent = `dp[${i}][${w}] = ${dp[i][w]} | ${item.parcel_id} (${item.weight_kg}kg > ${w}kg) → exceeds capacity, inherit dp[${i - 1}][${w}] = ${skipVal}`;
        } else {
          const takeVal = dp[i - 1][w - item.weight_kg] + item.value;
          bar.textContent = `dp[${i}][${w}] = max(skip: ${skipVal}, take ${item.parcel_id}: dp[${i - 1}][${w - item.weight_kg}]+${item.value} = ${takeVal}) = ${dp[i][w]}`;
        }
      });
    });
  }

  // Benchmarks
  async function runBenchmarkExperiment() {
    const btn = $("#btn-run-benchmark");
    btn.disabled = true;
    btn.textContent = "Running...";
    setEngineStatus(true, "Benchmarking...");
    try {
      const sizes = $("#bench-preset")
        .value.split(",")
        .map((x) => Number(x.trim()));
      const capacity_kg = Number($("#bench-cap").value) || 35;
      const report = await api("/api/benchmark", {
        method: "POST",
        body: JSON.stringify({ sizes, capacity_kg }),
      });
      state.benchmarkReport = report;
      renderBenchmarkResults(report);
      showToast("Scaling benchmark complete", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Run Benchmark";
      setEngineStatus(false, "Engine Ready");
    }
  }

  function renderBenchmarkResults(report) {
    globalThis.renderBenchmarkChart(
      $("#benchmark-svg"),
      $("#chart-popover"),
      report.results
    );
    $("#benchmark-tbody").innerHTML = report.results
      .map(
        (r) => `
      <tr>
        <td class="mono"><strong>${r.n_parcels}</strong></td>
        <td class="mono">${r.n_nodes}V / ${r.n_edges}E</td>
        <td class="mono">${r.selected_count}</td>
        <td class="mono">${r.max_value}</td>
        <td class="mono">${r.merge_sort_ms.toFixed(4)}</td>
        <td class="mono">${r.knapsack_dp_ms.toFixed(4)}</td>
        <td class="mono">${r.routing_ms.toFixed(4)}</td>
        <td class="mono"><strong>${r.total_ms.toFixed(4)}</strong></td>
      </tr>
    `
      )
      .join("");
  }

  // History & JSON
  async function loadHistory() {
    try {
      const { history } = await api("/api/history");
      state.history = history;
      const list = $("#history-list");
      if (!history || history.length === 0) {
        list.innerHTML = `<div style="text-align:center;padding:28px;color:var(--text-tertiary)">No logged runs yet. Click "Log Run" in the sidebar to save a snapshot.</div>`;
        return;
      }
      list.innerHTML = history
        .map(
          (item, idx) => `
        <div class="parcel-row">
          <div class="parcel-row-info">
            <div class="parcel-row-top">
              <strong>${item.scenario_name}</strong>
              <span class="pill pill-emerald mono">Val ${item.max_dp_value}</span>
              <span class="pill pill-accent mono">${item.total_route_cost}m</span>
            </div>
            <div class="parcel-row-sub mono">
              <span>${new Date(item.timestamp).toLocaleString()}</span>
              <span>${item.total_weight_kg}/${item.capacity_kg}kg</span>
              <span>${item.selected_count}/${item.parcel_count} parcels</span>
            </div>
          </div>
          <button class="btn btn-sm" data-restore-history="${idx}">Restore</button>
        </div>
      `
        )
        .join("");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  function renderJsonEditor() {
    $("#json-editor").value = JSON.stringify(state.scenario, null, 2);
  }

  // Parcel Modal
  function openParcelModal(parcel = null) {
    if (parcel) {
      state.editingParcelId = parcel.parcel_id;
      $("#parcel-form-title").textContent = `Edit Parcel · ${parcel.parcel_id}`;
      $("#p-id").value = parcel.parcel_id;
      $("#p-dest").value = parcel.destination;
      $("#p-prio").value = parcel.priority;
      $("#p-deadline").value = parcel.deadline_hr;
      $("#p-weight").value = parcel.weight_kg;
      $("#p-value").value = parcel.value;
    } else {
      state.editingParcelId = null;
      $("#parcel-form-title").textContent = "Add New Parcel";
      const nextNum = 101 + state.scenario.parcels.length;
      $("#p-id").value = `P${nextNum}`;
      $("#p-prio").value = 8;
      $("#p-deadline").value = 2.0;
      $("#p-weight").value = 4;
      $("#p-value").value = 115;
    }
    $("#modal-parcel").classList.add("open");
  }

  function openEdgeEditor(idx, [u, v, w]) {
    state.selectedEdgeIndex = idx;
    $("#edge-editor-label").textContent = `${u} ↔ ${v}`;
    $("#edge-weight-input").value = w;
    $("#edge-editor-bar").classList.remove("hidden");
    renderGraph(false);
  }

  function closeEdgeEditor() {
    state.selectedEdgeIndex = null;
    $("#edge-editor-bar").classList.add("hidden");
    renderGraph(false);
  }

  function bindEvents() {
    $("#btn-theme").addEventListener("click", toggleTheme);
    $("#btn-mobile-menu").addEventListener("click", () => {
      $("#sidebar").classList.toggle("mobile-open");
    });

    $$(".nav-item[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Keyboard shortcuts 1-4
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.key === "1") switchTab("dispatch");
      if (e.key === "2") switchTab("inspector");
      if (e.key === "3") switchTab("benchmark");
      if (e.key === "4") switchTab("history");
    });

    $("#dataset-select").addEventListener("change", (e) => {
      graphView.stopAnimation();
      loadDataset(e.target.value);
    });

    $("#btn-run-plan").addEventListener("click", () => recomputePlan());
    $("#btn-log-run").addEventListener("click", () => recomputePlan({ saveToHistory: true }));

    const handleCapacityChange = (val) => {
      const num = Math.max(1, Math.min(200, Math.floor(Number(val) || 1)));
      state.scenario.capacity_kg = num;
      syncCapacityControls(num);
      clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => recomputePlan(), 90);
    };

    $("#capacity-slider").addEventListener("input", (e) => handleCapacityChange(e.target.value));
    $("#capacity-input").addEventListener("change", (e) => handleCapacityChange(e.target.value));
    $$(".preset-chips .chip[data-cap]").forEach((btn) => {
      btn.addEventListener("click", () => handleCapacityChange(btn.dataset.cap));
    });

    $("#toggle-twoopt").addEventListener("change", (e) => {
      state.useTwoOpt = e.target.checked;
      graphView.stopAnimation();
      renderKPIs();
      renderGraph(false);
      renderInspector();
    });

    $("#btn-play-route").addEventListener("click", () => {
      if (graphView.isPlaying) {
        graphView.stopAnimation();
        $("#btn-play-route").textContent = "Play Route";
        return;
      }
      const activeRoute = state.useTwoOpt && state.plan.two_opt ? state.plan.two_opt : null;
      const legs = activeRoute ? activeRoute.routeLegs : state.plan.route_legs;
      $("#btn-play-route").textContent = "Pause";
      graphView.playRoute(legs, state.scenario.depot);
    });

    $("#btn-reset-anim").addEventListener("click", () => {
      graphView.stopAnimation();
      $("#btn-play-route").textContent = "Play Route";
      $("#anim-telemetry").textContent = `Standby at ${state.scenario.depot}`;
      renderRoutePills(0);
    });

    $("#btn-traffic-surge").addEventListener("click", () => {
      const edges = state.scenario.edges;
      if (!edges || edges.length === 0) return;
      const idx = Math.floor(Math.random() * edges.length);
      const [u, v, w] = edges[idx];
      const nextW = Math.max(1, Math.round(w * 1.5 * 10) / 10);
      edges[idx] = [u, v, nextW];
      showToast(`Traffic surge on ${u} ↔ ${v}: ${w}m → ${nextW}m`, "info");
      recomputePlan();
    });

    $("#btn-relayout").addEventListener("click", () => {
      graphView.resetCamera();
      renderGraph(true);
    });
    $("#btn-zoom-in").addEventListener("click", () => graphView.setZoom(graphView.zoom * 1.18));
    $("#btn-zoom-out").addEventListener("click", () => graphView.setZoom(graphView.zoom * 0.85));

    $("#btn-close-edge-bar").addEventListener("click", closeEdgeEditor);
    $("#btn-save-edge").addEventListener("click", () => {
      if (state.selectedEdgeIndex === null) return;
      const newW = Number($("#edge-weight-input").value);
      if (!Number.isFinite(newW) || newW < 0) {
        showToast("Weight must be >= 0", "error");
        return;
      }
      const edge = state.scenario.edges[state.selectedEdgeIndex];
      edge[2] = newW;
      showToast(`Road ${edge[0]} ↔ ${edge[1]} updated to ${newW} mins`, "success");
      recomputePlan();
    });

    $("#btn-delete-edge").addEventListener("click", () => {
      if (state.selectedEdgeIndex === null) return;
      const [u, v] = state.scenario.edges[state.selectedEdgeIndex];
      state.scenario.edges.splice(state.selectedEdgeIndex, 1);
      closeEdgeEditor();
      showToast(`Removed road ${u} ↔ ${v}`, "info");
      recomputePlan();
    });

    $$("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $(`#${btn.dataset.closeModal}`).classList.remove("open");
      });
    });

    $("#btn-open-parcel-modal").addEventListener("click", () => openParcelModal(null));

    $("#btn-random-parcel").addEventListener("click", () => {
      const nonDepot = state.scenario.nodes.filter((n) => n !== state.scenario.depot);
      const dest = nonDepot[Math.floor(Math.random() * nonDepot.length)] || state.scenario.depot;
      const id = `P${Math.floor(200 + Math.random() * 799)}`;
      state.scenario.parcels.push({
        parcel_id: id,
        priority: 1 + Math.floor(Math.random() * 10),
        deadline_hr: Math.round((1 + Math.random() * 7) * 2) / 2,
        weight_kg: 1 + Math.floor(Math.random() * 7),
        value: 50 + Math.floor(Math.random() * 110),
        destination: dest,
      });
      showToast(`Added ${id} → ${dest}`, "success");
      recomputePlan();
    });

    $("#parcel-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const pObj = {
        parcel_id: $("#p-id").value.trim(),
        destination: $("#p-dest").value,
        priority: Number($("#p-prio").value),
        deadline_hr: Number($("#p-deadline").value),
        weight_kg: Number($("#p-weight").value),
        value: Number($("#p-value").value),
      };
      if (!pObj.parcel_id) return;

      if (state.editingParcelId) {
        const idx = state.scenario.parcels.findIndex((p) => p.parcel_id === state.editingParcelId);
        if (idx >= 0) state.scenario.parcels[idx] = pObj;
        showToast(`Updated ${pObj.parcel_id}`, "success");
      } else {
        if (state.scenario.parcels.some((p) => p.parcel_id === pObj.parcel_id)) {
          showToast(`Parcel ID ${pObj.parcel_id} already exists.`, "error");
          return;
        }
        state.scenario.parcels.push(pObj);
        showToast(`Added ${pObj.parcel_id}`, "success");
      }
      $("#modal-parcel").classList.remove("open");
      recomputePlan();
    });

    $("#parcel-list").addEventListener("click", (e) => {
      const editId = e.target.getAttribute("data-edit-parcel");
      const delId = e.target.getAttribute("data-del-parcel");
      if (editId) {
        const p = state.scenario.parcels.find((x) => x.parcel_id === editId);
        if (p) openParcelModal(p);
      } else if (delId) {
        state.scenario.parcels = state.scenario.parcels.filter((x) => x.parcel_id !== delId);
        showToast(`Removed ${delId}`, "info");
        recomputePlan();
      }
    });

    $$("#manifest-filter-group .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.manifestFilter = btn.dataset.filter;
        renderManifest();
      });
    });

    $("#parcel-search").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderManifest();
    });

    $("#btn-add-node").addEventListener("click", () => {
      $("#new-node-name").value = `Sector_${String.fromCharCode(65 + state.scenario.nodes.length)}`;
      $("#modal-node").classList.add("open");
    });

    $("#form-add-node").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("#new-node-name").value.trim().replace(/\s+/g, "_");
      const target = $("#new-node-connect").value;
      const w = Number($("#new-node-weight").value);
      if (!name || state.scenario.nodes.includes(name)) {
        showToast("Node name is empty or already exists.", "error");
        return;
      }
      state.scenario.nodes.push(name);
      state.scenario.edges.push([target, name, w]);
      $("#modal-node").classList.remove("open");
      populateNodeSelects();
      showToast(`Added hub ${name} connected to ${target}`, "success");
      recomputePlan({ forceRelayout: true });
    });

    $("#btn-add-edge").addEventListener("click", () => $("#modal-edge").classList.add("open"));
    $("#form-add-edge").addEventListener("submit", (e) => {
      e.preventDefault();
      const u = $("#edge-from").value;
      const v = $("#edge-to").value;
      const w = Number($("#edge-dist").value);
      if (u === v) {
        showToast("Select two distinct hubs.", "error");
        return;
      }
      const existing = state.scenario.edges.find(
        ([a, b]) => (a === u && b === v) || (a === v && b === u)
      );
      if (existing) existing[2] = w;
      else state.scenario.edges.push([u, v, w]);
      $("#modal-edge").classList.remove("open");
      showToast(`Road ${u} ↔ ${v} set to ${w}m`, "success");
      recomputePlan();
    });

    $("#btn-save-scenario").addEventListener("click", () => {
      $("#save-id").value = `${state.currentDatasetId}_custom`;
      $("#save-desc").value = state.scenario.description || "Custom Courier Network";
      $("#modal-save").classList.add("open");
    });

    $("#form-save-scenario").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const id = $("#save-id").value.trim();
        const description = $("#save-desc").value.trim();
        const res = await api("/api/datasets", {
          method: "POST",
          body: JSON.stringify({ ...state.scenario, id, description }),
        });
        $("#modal-save").classList.remove("open");
        state.currentDatasetId = res.id;
        await refreshDatasetList();
        showToast(res.message, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("#btn-run-benchmark").addEventListener("click", runBenchmarkExperiment);

    $("#btn-clear-history").addEventListener("click", async () => {
      await api("/api/history", { method: "DELETE" });
      loadHistory();
      showToast("History cleared.", "info");
    });

    $("#history-list").addEventListener("click", (e) => {
      const idxStr = e.target.getAttribute("data-restore-history");
      if (idxStr === null) return;
      const entry = state.history[Number(idxStr)];
      if (entry && entry.snapshot) {
        state.scenario = JSON.parse(JSON.stringify(entry.snapshot));
        syncCapacityControls(state.scenario.capacity_kg);
        populateNodeSelects();
        switchTab("dispatch");
        recomputePlan({ forceRelayout: true });
        showToast(`Restored: ${entry.scenario_name}`, "success");
      }
    });

    $("#btn-apply-json").addEventListener("click", async () => {
      try {
        const parsed = JSON.parse($("#json-editor").value);
        state.scenario = parsed;
        syncCapacityControls(parsed.capacity_kg);
        populateNodeSelects();
        await recomputePlan({ forceRelayout: true });
        switchTab("dispatch");
        showToast("JSON applied & re-optimized!", "success");
      } catch (err) {
        showToast(`Invalid JSON: ${err.message}`, "error");
      }
    });

    $("#btn-download-json").addEventListener("click", () => {
      const blob = new Blob([$("#json-editor").value], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.currentDatasetId || "courier_scenario"}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  async function init() {
    initTheme();
    graphView = new globalThis.NetworkGraphView($("#network-svg"), {
      onEdgeClick: (idx, edge) => openEdgeEditor(idx, edge),
      onNodeHover: (nodeName, distStr, isStop, assigned) => {
        $("#hud-node-title").textContent = nodeName;
        const parcelText =
          assigned && assigned.length > 0
            ? `${assigned.length} loaded (${assigned.map((p) => p.parcel_id).join(", ")})`
            : isStop
            ? "Scheduled stop"
            : "No loaded parcels";
        $("#hud-node-detail").textContent = `Dijkstra from Depot: ${distStr} · ${parcelText}`;
      },
      onTelemetry: (msg, stopIdx) => {
        $("#anim-telemetry").textContent = msg;
        renderRoutePills(stopIdx);
      },
      onAnimationEnd: () => {
        $("#btn-play-route").textContent = "Play Route";
      },
    });

    bindEvents();
    await refreshDatasetList();
    await loadDataset(state.currentDatasetId);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
