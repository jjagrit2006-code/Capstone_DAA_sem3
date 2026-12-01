(function (global) {
  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== null) node.textContent = text;
    return node;
  }

  function renderBenchmarkChart(svgEl, tooltipEl, results) {
    svgEl.innerHTML = "";
    if (!results || results.length === 0) return;

    const W = 960;
    const H = 320;
    const pad = { top: 34, right: 32, bottom: 44, left: 64 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxN = Math.max(...results.map((r) => r.n_parcels));
    const minN = Math.min(...results.map((r) => r.n_parcels));
    const maxY =
      Math.max(
        0.5,
        ...results.flatMap((r) => [r.merge_sort_ms, r.knapsack_dp_ms, r.routing_ms])
      ) * 1.18;

    const xScale = (n) => {
      if (maxN === minN) return pad.left + plotW / 2;
      return pad.left + ((n - minN) / (maxN - minN)) * plotW;
    };
    const yScale = (ms) => pad.top + plotH - (ms / maxY) * plotH;

    const defs = el("defs");
    const series = [
      { id: "grad-sort", key: "merge_sort_ms", label: "Merge Sort O(n log n)", color: "#2563eb" },
      { id: "grad-dp", key: "knapsack_dp_ms", label: "0/1 Knapsack DP O(n × W)", color: "#059669" },
      { id: "grad-route", key: "routing_ms", label: "Dijkstra + NN-TSP", color: "#d97706" },
    ];

    series.forEach((s) => {
      const grad = el("linearGradient", { id: s.id, x1: "0", y1: "0", x2: "0", y2: "1" });
      grad.appendChild(el("stop", { offset: "0%", "stop-color": s.color, "stop-opacity": "0.18" }));
      grad.appendChild(el("stop", { offset: "100%", "stop-color": s.color, "stop-opacity": "0.0" }));
      defs.appendChild(grad);
    });
    svgEl.appendChild(defs);

    // Grid lines
    for (let i = 0; i <= 5; i++) {
      const val = (maxY * i) / 5;
      const y = yScale(val);
      svgEl.appendChild(
        el("line", {
          x1: pad.left,
          y1: y,
          x2: W - pad.right,
          y2: y,
          stroke: "var(--border)",
          "stroke-dasharray": i === 0 ? "" : "4 4",
        })
      );
      svgEl.appendChild(
        el(
          "text",
          {
            x: pad.left - 10,
            y: y + 4,
            "text-anchor": "end",
            "font-size": "11",
            "font-family": "var(--font-mono)",
            fill: "var(--text-tertiary)",
          },
          val.toFixed(2)
        )
      );
    }

    svgEl.appendChild(
      el(
        "text",
        {
          x: 16,
          y: pad.top + plotH / 2,
          transform: `rotate(-90 16 ${pad.top + plotH / 2})`,
          "text-anchor": "middle",
          "font-size": "11.5",
          "font-weight": "600",
          fill: "var(--text-secondary)",
        },
        "Execution Time (ms)"
      )
    );

    results.forEach((r) => {
      svgEl.appendChild(
        el(
          "text",
          {
            x: xScale(r.n_parcels),
            y: H - 17,
            "text-anchor": "middle",
            "font-size": "11",
            "font-family": "var(--font-mono)",
            fill: "var(--text-tertiary)",
          },
          `${r.n_parcels}`
        )
      );
    });

    svgEl.appendChild(
      el(
        "text",
        {
          x: pad.left + plotW / 2,
          y: H - 2,
          "text-anchor": "middle",
          "font-size": "11.5",
          "font-weight": "600",
          fill: "var(--text-secondary)",
        },
        "Dataset Scale (N Parcels)"
      )
    );

    // Legend
    series.forEach((s, idx) => {
      const lx = pad.left + idx * 235;
      svgEl.appendChild(el("circle", { cx: lx + 5, cy: 11, r: 4.5, fill: s.color }));
      svgEl.appendChild(
        el(
          "text",
          {
            x: lx + 16,
            y: 15,
            "font-size": "11.5",
            "font-weight": "600",
            fill: "var(--text-primary)",
          },
          s.label
        )
      );
    });

    // Area + Line + Interactive Points
    const baseY = pad.top + plotH;
    series.forEach((s) => {
      const coords = results.map((r) => ({ x: xScale(r.n_parcels), y: yScale(r[s.key]) }));
      const linePts = coords.map((c) => `${c.x},${c.y}`).join(" ");
      const areaPts = `${coords[0].x},${baseY} ${linePts} ${coords[coords.length - 1].x},${baseY}`;

      svgEl.appendChild(el("polygon", { points: areaPts, fill: `url(#${s.id})` }));
      svgEl.appendChild(
        el("polyline", {
          points: linePts,
          fill: "none",
          stroke: s.color,
          "stroke-width": 2.6,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        })
      );

      results.forEach((r, i) => {
        const { x: cx, y: cy } = coords[i];
        const dot = el("circle", {
          cx,
          cy,
          r: 4.5,
          fill: s.color,
          stroke: "var(--bg-surface)",
          "stroke-width": 2,
          style: "cursor:pointer",
        });

        dot.addEventListener("mouseenter", () => {
          tooltipEl.style.display = "block";
          tooltipEl.innerHTML = `
            <div style="font-weight:700;margin-bottom:4px">N = ${r.n_parcels} parcels · ${r.n_nodes} hubs</div>
            <div>Merge Sort: <strong>${r.merge_sort_ms.toFixed(4)} ms</strong></div>
            <div>Knapsack DP: <strong>${r.knapsack_dp_ms.toFixed(4)} ms</strong></div>
            <div>Dijkstra + TSP: <strong>${r.routing_ms.toFixed(4)} ms</strong></div>
          `;
          const rect = svgEl.getBoundingClientRect();
          const px = (cx / W) * rect.width;
          const py = (cy / H) * rect.height;
          tooltipEl.style.left = `${Math.min(rect.width - 210, Math.max(12, px + 14))}px`;
          tooltipEl.style.top = `${Math.max(10, py - 24)}px`;
        });

        dot.addEventListener("mouseleave", () => {
          tooltipEl.style.display = "none";
        });

        svgEl.appendChild(dot);
      });
    });
  }

  global.renderBenchmarkChart = renderBenchmarkChart;
})(window);
