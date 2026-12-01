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

  class NetworkGraphView {
    constructor(svgEl, callbacks = {}) {
      this.svg = svgEl;
      this.viewport = svgEl.querySelector("#svg-viewport");
      this.edgesGroup = svgEl.querySelector("#svg-edges");
      this.routeGroup = svgEl.querySelector("#svg-route-edges");
      this.nodesGroup = svgEl.querySelector("#svg-nodes");
      this.vanGroup = svgEl.querySelector("#svg-van");
      this.callbacks = callbacks;

      this.positions = {};
      this.zoom = 1;
      this.pan = { x: 0, y: 0 };
      this.draggingNode = null;
      this.panning = false;
      this.panStart = { x: 0, y: 0 };

      this.animId = null;
      this.isPlaying = false;
      this.currentState = null;

      this._bindInteractions();
    }

    _bindInteractions() {
      this.svg.addEventListener("wheel", (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        this.setZoom(this.zoom * factor);
      }, { passive: false });

      this.svg.addEventListener("mousedown", (e) => {
        if (e.target === this.svg || e.target === this.viewport) {
          this.panning = true;
          this.panStart = { x: e.clientX - this.pan.x, y: e.clientY - this.pan.y };
        }
      });

      window.addEventListener("mousemove", (e) => {
        if (this.draggingNode) {
          const pt = this._clientToWorld(e.clientX, e.clientY);
          this.positions[this.draggingNode] = { x: pt.x, y: pt.y };
          this._renderOnlyPositions();
          return;
        }
        if (this.panning) {
          this.pan = {
            x: e.clientX - this.panStart.x,
            y: e.clientY - this.panStart.y,
          };
          this._applyTransform();
        }
      });

      window.addEventListener("mouseup", () => {
        this.draggingNode = null;
        this.panning = false;
      });
    }

    _clientToWorld(clientX, clientY) {
      const rect = this.svg.getBoundingClientRect();
      const vb = this.svg.viewBox.baseVal;
      const sx = ((clientX - rect.left) / rect.width) * vb.width;
      const sy = ((clientY - rect.top) / rect.height) * vb.height;
      return {
        x: (sx - this.pan.x) / this.zoom,
        y: (sy - this.pan.y) / this.zoom,
      };
    }

    setZoom(nextZoom) {
      this.zoom = Math.max(0.45, Math.min(2.6, nextZoom));
      this._applyTransform();
    }

    resetCamera() {
      this.zoom = 1;
      this.pan = { x: 0, y: 0 };
      this._applyTransform();
    }

    _applyTransform() {
      this.viewport.setAttribute(
        "transform",
        `translate(${this.pan.x}, ${this.pan.y}) scale(${this.zoom})`
      );
    }

    computeLayout(nodes, edges, depot) {
      const W = 900;
      const H = 540;
      const cx = W / 2;
      const cy = H / 2;

      const n = nodes.length;
      if (n === 0) return;

      const ordered = [depot, ...nodes.filter((x) => x !== depot)];
      const pos = {};
      pos[depot] = { x: cx, y: cy };

      const others = ordered.slice(1);
      if (others.length <= 8) {
        const radiusX = W * 0.31;
        const radiusY = H * 0.34;
        others.forEach((node, idx) => {
          const angle = (2 * Math.PI * idx) / others.length - Math.PI / 2;
          pos[node] = {
            x: cx + Math.cos(angle) * radiusX,
            y: cy + Math.sin(angle) * radiusY,
          };
        });
      } else {
        others.forEach((node, idx) => {
          const ring = idx < 12 ? 1 : idx < 30 ? 2 : 3;
          const ringCount =
            ring === 1
              ? Math.min(12, others.length)
              : ring === 2
              ? Math.min(18, others.length - 12)
              : others.length - 30;
          const ringIdx = ring === 1 ? idx : ring === 2 ? idx - 12 : idx - 30;
          const rx = ring === 1 ? 135 : ring === 2 ? 260 : 375;
          const ry = ring === 1 ? 95 : ring === 2 ? 175 : 228;
          const angle = (2 * Math.PI * ringIdx) / Math.max(1, ringCount) + ring * 0.35;
          pos[node] = {
            x: cx + Math.cos(angle) * rx,
            y: cy + Math.sin(angle) * ry,
          };
        });

        const disp = {};
        const k = Math.sqrt((W * H) / n) * 0.72;
        for (let iter = 0; iter < 55; iter++) {
          for (const nd of nodes) disp[nd] = { x: 0, y: 0 };

          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              const u = nodes[i];
              const v = nodes[j];
              const dx = pos[u].x - pos[v].x;
              const dy = pos[u].y - pos[v].y;
              const dist = Math.hypot(dx, dy) || 0.1;
              const rep = (k * k) / dist;
              const fx = (dx / dist) * rep;
              const fy = (dy / dist) * rep;
              disp[u].x += fx;
              disp[u].y += fy;
              disp[v].x -= fx;
              disp[v].y -= fy;
            }
          }

          for (const [u, v] of edges) {
            if (!pos[u] || !pos[v]) continue;
            const dx = pos[u].x - pos[v].x;
            const dy = pos[u].y - pos[v].y;
            const dist = Math.hypot(dx, dy) || 0.1;
            const att = (dist * dist) / (k * 1.4);
            const fx = (dx / dist) * att;
            const fy = (dy / dist) * att;
            disp[u].x -= fx;
            disp[u].y -= fy;
            disp[v].x += fx;
            disp[v].y += fy;
          }

          const temp = 14 * (1 - iter / 56);
          for (const nd of nodes) {
            if (nd === depot) continue;
            const dLen = Math.hypot(disp[nd].x, disp[nd].y) || 1;
            pos[nd].x += (disp[nd].x / dLen) * Math.min(dLen, temp);
            pos[nd].y += (disp[nd].y / dLen) * Math.min(dLen, temp);
            pos[nd].x = Math.max(58, Math.min(W - 58, pos[nd].x));
            pos[nd].y = Math.max(48, Math.min(H - 48, pos[nd].y));
          }
        }
      }

      this.positions = pos;
    }

    render(state, forceRelayout = false) {
      this.currentState = state;
      const { nodes, edges, depot } = state.scenario;
      const missingPos = nodes.some((nd) => !this.positions[nd]);
      if (forceRelayout || missingPos || Object.keys(this.positions).length !== nodes.length) {
        this.computeLayout(nodes, edges, depot);
      }
      this._renderOnlyPositions();
    }

    _renderOnlyPositions() {
      if (!this.currentState) return;
      const { scenario, plan, useTwoOpt, selectedEdgeIndex } = this.currentState;
      const { nodes, edges, depot } = scenario;
      const activeRoute = useTwoOpt && plan?.two_opt ? plan.two_opt : null;
      const routeLegs = activeRoute ? activeRoute.routeLegs : (plan?.route_legs || []);
      const routeNodes = activeRoute ? activeRoute.route : (plan?.route_nodes || []);
      const depotDistances = plan?.depot_distances || {};

      // Map stop visit sequence numbers (deduped visual order)
      const stopBadges = {};
      let stopCounter = 1;
      for (let i = 1; i < routeNodes.length - 1; i++) {
        const nd = routeNodes[i];
        if (nd === depot) continue;
        if (!stopBadges[nd]) {
          stopBadges[nd] = stopCounter++;
        }
      }

      // Count selected parcels per node for hover HUD
      const parcelsByNode = {};
      (plan?.selected_parcels || []).forEach((p) => {
        if (!parcelsByNode[p.destination]) parcelsByNode[p.destination] = [];
        parcelsByNode[p.destination].push(p);
      });

      const activeNodeSet = new Set(routeNodes);
      const isLarge = nodes.length > 18;

      this.edgesGroup.innerHTML = "";
      this.routeGroup.innerHTML = "";
      this.nodesGroup.innerHTML = "";

      // Draw base road edges
      edges.forEach(([u, v, w], idx) => {
        const pu = this.positions[u];
        const pv = this.positions[v];
        if (!pu || !pv) return;
        const isEdited = idx === selectedEdgeIndex;

        const g = el("g", { style: "cursor:pointer" });
        const hitLine = el("line", {
          x1: pu.x,
          y1: pu.y,
          x2: pv.x,
          y2: pv.y,
          stroke: "transparent",
          "stroke-width": 16,
        });
        const line = el("line", {
          x1: pu.x,
          y1: pu.y,
          x2: pv.x,
          y2: pv.y,
          stroke: isEdited ? "var(--amber)" : "var(--border-strong)",
          "stroke-width": isEdited ? 3.5 : isLarge ? 1.15 : 2,
          "stroke-opacity": isLarge ? 0.45 : 0.85,
        });

        g.appendChild(line);
        g.appendChild(hitLine);

        if (!isLarge || isEdited) {
          const mx = (pu.x + pv.x) / 2;
          const my = (pu.y + pv.y) / 2;
          const pill = el("rect", {
            x: mx - 15,
            y: my - 9.5,
            width: 30,
            height: 19,
            rx: 9.5,
            fill: "var(--bg-surface)",
            stroke: isEdited ? "var(--amber)" : "var(--border-strong)",
            "stroke-width": 1,
          });
          const label = el(
            "text",
            {
              x: mx,
              y: my + 3.5,
              "text-anchor": "middle",
              "font-size": "10",
              "font-weight": "700",
              "font-family": "var(--font-mono)",
              fill: isEdited ? "var(--amber)" : "var(--text-secondary)",
            },
            `${w}m`
          );
          g.appendChild(pill);
          g.appendChild(label);
        }

        g.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.callbacks.onEdgeClick) {
            this.callbacks.onEdgeClick(idx, [u, v, w]);
          }
        });
        this.edgesGroup.appendChild(g);
      });

      // Draw active Dijkstra route with soft glow + directional dashes
      const drawnRouteSegments = new Set();
      routeLegs.forEach((leg) => {
        const path = leg.pathNodes || [];
        for (let i = 0; i < path.length - 1; i++) {
          const a = path[i];
          const b = path[i + 1];
          const pa = this.positions[a];
          const pb = this.positions[b];
          if (!pa || !pb) continue;
          const key = `${a}->${b}`;
          if (drawnRouteSegments.has(key)) continue;
          drawnRouteSegments.add(key);

          const dx = pb.x - pa.x;
          const dy = pb.y - pa.y;
          const dist = Math.hypot(dx, dy) || 1;
          const rPad = isLarge ? 14 : 23;
          const tx = pb.x - (dx / dist) * rPad;
          const ty = pb.y - (dy / dist) * rPad;

          // Glow underlay
          this.routeGroup.appendChild(
            el("line", {
              x1: pa.x,
              y1: pa.y,
              x2: tx,
              y2: ty,
              stroke: "var(--accent)",
              "stroke-width": isLarge ? 4.5 : 6.5,
              "stroke-opacity": 0.2,
              "stroke-linecap": "round",
            })
          );

          // Animated directional dash
          this.routeGroup.appendChild(
            el("line", {
              x1: pa.x,
              y1: pa.y,
              x2: tx,
              y2: ty,
              stroke: "var(--accent)",
              "stroke-width": isLarge ? 2.4 : 3.4,
              "stroke-linecap": "round",
              class: "route-dash-anim",
              "marker-end": "url(#arrow-active)",
            })
          );
        }
      });

      // Draw nodes
      nodes.forEach((nodeName) => {
        const p = this.positions[nodeName];
        if (!p) return;
        const isDepot = nodeName === depot;
        const isStop = !isDepot && activeNodeSet.has(nodeName);
        const radius = isDepot ? (isLarge ? 15 : 22) : isStop ? (isLarge ? 11.5 : 18) : isLarge ? 8 : 15;

        const g = el("g", {
          transform: `translate(${p.x}, ${p.y})`,
          style: "cursor:grab",
        });

        if (isDepot) {
          g.appendChild(
            el("circle", {
              r: radius + 4,
              fill: "none",
              stroke: "var(--indigo)",
              "stroke-width": 2,
              class: "depot-pulse",
            })
          );
        }

        if (isDepot || isStop) {
          g.appendChild(
            el("circle", {
              r: radius + 5,
              fill: isDepot ? "var(--indigo-soft)" : "var(--emerald-soft)",
            })
          );
        }

        const fill = isDepot
          ? "var(--indigo)"
          : isStop
          ? "var(--emerald)"
          : "var(--bg-surface)";
        const stroke = isDepot
          ? "#fff"
          : isStop
          ? "#fff"
          : "var(--border-strong)";

        g.appendChild(
          el("circle", {
            r: radius,
            fill,
            stroke,
            "stroke-width": isDepot || isStop ? 2.5 : 2,
          })
        );

        // Hub icon inside Depot
        if (isDepot) {
          g.appendChild(
            el("path", {
              d: isLarge ? "M-5 4V-1L0 -5L5 -1V4H2V1H-2V4Z" : "M-7 5V-2L0 -7L7 -2V5H2.5V1H-2.5V5Z",
              fill: "#fff",
            })
          );
        } else if (isStop && !isLarge) {
          g.appendChild(
            el("circle", {
              r: 4,
              fill: "#fff",
            })
          );
        }

        // Corner Visit Badge (#1, #2, ...)
        if (stopBadges[nodeName]) {
          const bx = radius * 0.78;
          const by = -radius * 0.78;
          g.appendChild(
            el("circle", {
              cx: bx,
              cy: by,
              r: isLarge ? 7 : 9,
              fill: "var(--accent)",
              stroke: "var(--bg-surface)",
              "stroke-width": 1.8,
            })
          );
          g.appendChild(
            el(
              "text",
              {
                x: bx,
                y: by + 3.2,
                "text-anchor": "middle",
                "font-size": isLarge ? "8.5" : "9.5",
                "font-weight": "800",
                fill: "#fff",
              },
              `${stopBadges[nodeName]}`
            )
          );
        }

        // Clean pill label below node
        if (!isLarge || isDepot || isStop) {
          const shortLabel = isLarge
            ? nodeName.replace("Hub_", "H").replace("Sector_", "S")
            : nodeName;
          const ly = radius + 16;
          const lw = Math.max(46, shortLabel.length * 6.8 + 14);
          g.appendChild(
            el("rect", {
              x: -lw / 2,
              y: ly - 10,
              width: lw,
              height: 16,
              rx: 8,
              fill: "var(--bg-glass)",
              stroke: "var(--border)",
              "stroke-width": 0.8,
            })
          );
          g.appendChild(
            el(
              "text",
              {
                y: ly + 1.5,
                "text-anchor": "middle",
                "font-size": isLarge ? "9.5" : "10.5",
                "font-weight": "700",
                fill: "var(--text-primary)",
              },
              shortLabel
            )
          );
        }

        g.addEventListener("mousedown", (e) => {
          e.stopPropagation();
          this.draggingNode = nodeName;
        });

        g.addEventListener("mouseenter", () => {
          const d = depotDistances[nodeName];
          const distStr = d !== undefined && d !== null ? `${d} mins` : "Unreachable";
          const assigned = parcelsByNode[nodeName] || [];
          if (this.callbacks.onNodeHover) {
            this.callbacks.onNodeHover(nodeName, distStr, isStop, assigned);
          }
        });

        this.nodesGroup.appendChild(g);
      });
    }

    stopAnimation() {
      if (this.animId) {
        cancelAnimationFrame(this.animId);
        this.animId = null;
      }
      this.isPlaying = false;
      this.vanGroup.style.display = "none";
      if (this.callbacks.onAnimationEnd) {
        this.callbacks.onAnimationEnd();
      }
    }

    playRoute(routeLegs, depot) {
      this.stopAnimation();
      if (!routeLegs || routeLegs.length === 0) return;

      const segments = [];
      let cumTime = 0;
      routeLegs.forEach((leg, legIdx) => {
        const path = leg.pathNodes && leg.pathNodes.length >= 2 ? leg.pathNodes : [leg.from, leg.to];
        const hopCount = Math.max(1, path.length - 1);
        for (let i = 0; i < path.length - 1; i++) {
          const from = path[i];
          const to = path[i + 1];
          const p1 = this.positions[from];
          const p2 = this.positions[to];
          if (p1 && p2) {
            const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
            segments.push({
              legIdx,
              legFrom: leg.from,
              legTo: leg.to,
              legCost: leg.cost,
              x1: p1.x,
              y1: p1.y,
              x2: p2.x,
              y2: p2.y,
              angle,
              cumBefore: cumTime,
              hopDurationMs: Math.max(420, Math.min(1100, (leg.cost / hopCount) * 135)),
            });
          }
        }
        cumTime += leg.cost;
      });

      if (segments.length === 0) {
        if (this.callbacks.onTelemetry) {
          this.callbacks.onTelemetry(`At ${depot} · No active stops`, 0);
        }
        return;
      }

      this.isPlaying = true;
      this.vanGroup.style.display = "block";
      let segIdx = 0;
      let segStart = performance.now();

      const step = (now) => {
        if (!this.isPlaying) return;
        const seg = segments[segIdx];
        const elapsed = now - segStart;
        const t = Math.min(1, elapsed / seg.hopDurationMs);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

        const x = seg.x1 + (seg.x2 - seg.x1) * eased;
        const y = seg.y1 + (seg.y2 - seg.y1) * eased;
        this.vanGroup.setAttribute("transform", `translate(${x}, ${y})`);

        if (this.callbacks.onTelemetry) {
          const estTime = (seg.cumBefore + seg.legCost * eased).toFixed(1);
          this.callbacks.onTelemetry(
            `Leg ${seg.legIdx + 1}: ${seg.legFrom} → ${seg.legTo} · ${estTime} mins`,
            seg.legIdx + 1
          );
        }

        if (t >= 1) {
          segIdx += 1;
          segStart = now;
          if (segIdx >= segments.length) {
            this.isPlaying = false;
            if (this.callbacks.onTelemetry) {
              this.callbacks.onTelemetry(
                `Tour Complete · ${cumTime.toFixed(1)} mins total`,
                routeLegs.length
              );
            }
            if (this.callbacks.onAnimationEnd) {
              this.callbacks.onAnimationEnd();
            }
            return;
          }
        }
        this.animId = requestAnimationFrame(step);
      };

      this.animId = requestAnimationFrame(step);
    }
  }

  global.NetworkGraphView = NetworkGraphView;
})(window);
