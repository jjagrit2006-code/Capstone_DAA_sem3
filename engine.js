const { performance } = require("perf_hooks");

/**
 * Exact comparator matching sorting.py: (-priority, deadline_hr, parcel_id)
 */
function compareParcelKey(a, b) {
  if (a.priority !== b.priority) {
    return b.priority - a.priority; // descending priority
  }
  if (a.deadline_hr !== b.deadline_hr) {
    return a.deadline_hr - b.deadline_hr; // ascending deadline
  }
  if (a.parcel_id < b.parcel_id) return -1;
  if (a.parcel_id > b.parcel_id) return 1;
  return 0;
}

/**
 * Recursive Merge Sort matching sorting.py O(n log n)
 */
function mergeSortParcels(parcels) {
  let comparisons = 0;
  let merges = 0;

  function merge(left, right) {
    merges += 1;
    const merged = [];
    let i = 0;
    let j = 0;
    while (i < left.length && j < right.length) {
      comparisons += 1;
      if (compareParcelKey(left[i], right[j]) <= 0) {
        merged.push(left[i]);
        i += 1;
      } else {
        merged.push(right[j]);
        j += 1;
      }
    }
    while (i < left.length) merged.push(left[i++]);
    while (j < right.length) merged.push(right[j++]);
    return merged;
  }

  function sort(arr) {
    if (arr.length <= 1) return arr.slice();
    const mid = Math.floor(arr.length / 2);
    const left = sort(arr.slice(0, mid));
    const right = sort(arr.slice(mid));
    return merge(left, right);
  }

  const sorted = sort(parcels);
  return { sorted, comparisons, merges };
}

/**
 * 0/1 Knapsack DP matching knapsack.py O(n * W)
 */
function knapsackSelectParcels(parcels, capacityKg, includeDpTable = true) {
  const n = parcels.length;
  const W = Math.max(0, Math.floor(Number(capacityKg) || 0));

  if (n === 0 || W <= 0) {
    return {
      selected: [],
      rejected: parcels.slice(),
      maxValue: 0,
      dp: includeDpTable ? Array.from({ length: n + 1 }, () => Array(W + 1).fill(0)) : null,
      backtrackSteps: [],
    };
  }

  const dp = Array.from({ length: n + 1 }, () => new Int32Array(W + 1));

  for (let i = 1; i <= n; i++) {
    const item = parcels[i - 1];
    const wt = Math.max(0, Math.floor(Number(item.weight_kg) || 0));
    const val = Math.floor(Number(item.value) || 0);
    const prevRow = dp[i - 1];
    const curRow = dp[i];
    for (let w = 0; w <= W; w++) {
      let best = prevRow[w];
      if (wt <= w) {
        const candidate = prevRow[w - wt] + val;
        if (candidate > best) {
          best = candidate;
        }
      }
      curRow[w] = best;
    }
  }

  const selected = [];
  const selectedIds = new Set();
  const backtrackSteps = [];
  let w = W;

  for (let i = n; i >= 1; i--) {
    const taken = dp[i][w] !== dp[i - 1][w];
    const chosen = parcels[i - 1];
    backtrackSteps.push({
      i,
      w,
      taken,
      parcel_id: chosen.parcel_id,
      value_at_cell: dp[i][w],
    });
    if (taken) {
      selected.push(chosen);
      selectedIds.add(chosen.parcel_id);
      w -= Math.max(0, Math.floor(Number(chosen.weight_kg) || 0));
    }
  }

  selected.reverse();
  backtrackSteps.reverse();
  const rejected = parcels.filter((p) => !selectedIds.has(p.parcel_id));

  // Only serialize full DP matrix when reasonably sized for interactive inspection
  let dpSerializable = null;
  if (includeDpTable && (n + 1) * (W + 1) <= 3200) {
    dpSerializable = dp.map((row) => Array.from(row));
  }

  return {
    selected,
    rejected,
    maxValue: dp[n][W],
    dp: dpSerializable,
    backtrackSteps,
  };
}

/**
 * Binary Min-Heap for Dijkstra's Algorithm
 */
class MinHeap {
  constructor() {
    this.heap = [];
  }
  get size() {
    return this.heap.length;
  }
  push(item) {
    this.heap.push(item);
    this._bubbleUp(this.heap.length - 1);
  }
  pop() {
    if (this.heap.length === 0) return null;
    const top = this.heap[0];
    const end = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = end;
      this._sinkDown(0);
    }
    return top;
  }
  _bubbleUp(idx) {
    const element = this.heap[idx];
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parent = this.heap[parentIdx];
      if (element[0] >= parent[0]) break;
      this.heap[idx] = parent;
      idx = parentIdx;
    }
    this.heap[idx] = element;
  }
  _sinkDown(idx) {
    const len = this.heap.length;
    const element = this.heap[idx];
    while (true) {
      const leftIdx = (idx << 1) + 1;
      const rightIdx = leftIdx + 1;
      let swap = -1;
      if (leftIdx < len && this.heap[leftIdx][0] < element[0]) {
        swap = leftIdx;
      }
      if (
        rightIdx < len &&
        this.heap[rightIdx][0] < (swap === -1 ? element[0] : this.heap[leftIdx][0])
      ) {
        swap = rightIdx;
      }
      if (swap === -1) break;
      this.heap[idx] = this.heap[swap];
      idx = swap;
    }
    this.heap[idx] = element;
  }
}

/**
 * Dijkstra's shortest paths matching graph_routing.py O((V + E) log V)
 */
function dijkstra(graph, start) {
  const dist = {};
  const parent = {};
  for (const node of Object.keys(graph)) {
    dist[node] = Infinity;
  }
  if (!(start in graph)) {
    return { dist, parent };
  }

  dist[start] = 0.0;
  const pq = new MinHeap();
  pq.push([0.0, start]);

  while (pq.size > 0) {
    const [curD, u] = pq.pop();
    if (curD > dist[u]) continue;
    const neighbors = graph[u] || [];
    for (const [v, weight] of neighbors) {
      if (weight < 0) {
        throw new Error("Graph edge weights must be non-negative.");
      }
      const newD = curD + weight;
      if (newD < dist[v]) {
        dist[v] = newD;
        parent[v] = u;
        pq.push([newD, v]);
      }
    }
  }

  return { dist, parent };
}

function reconstructPath(parentMap, src, dst) {
  if (src === dst) return [src];
  const path = [];
  let cur = dst;
  const guard = new Set();
  while (cur !== undefined) {
    if (guard.has(cur)) break;
    guard.add(cur);
    path.push(cur);
    if (cur === src) break;
    cur = parentMap[cur];
  }
  path.reverse();
  if (path[0] !== src) return [];
  return path;
}

/**
 * Nearest-Neighbor TSP route matching graph_routing.py
 */
function nearestNeighborRoute(graph, depot, stops) {
  const relevantNodes = Array.from(new Set([depot, ...stops]));
  const allDists = {};
  const allParents = {};

  for (const src of relevantNodes) {
    const { dist, parent } = dijkstra(graph, src);
    allDists[src] = dist;
    allParents[src] = parent;
  }

  const unvisited = stops.filter((s) => s !== depot);
  let current = depot;
  const route = [depot];
  const routeLegs = [];
  let totalCost = 0.0;

  while (unvisited.length > 0) {
    let bestIdx = 0;
    let bestCost = Infinity;
    for (let i = 0; i < unvisited.length; i++) {
      const candidate = unvisited[i];
      const cost = allDists[current]?.[candidate] ?? Infinity;
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    const nextNode = unvisited[bestIdx];
    if (!Number.isFinite(bestCost)) {
      throw new Error(`No path from ${current} to ${nextNode}`);
    }
    const pathNodes = reconstructPath(allParents[current], current, nextNode);
    routeLegs.push({
      from: current,
      to: nextNode,
      cost: Math.round(bestCost * 100) / 100,
      pathNodes,
    });
    totalCost += bestCost;
    route.push(nextNode);
    current = nextNode;
    unvisited.splice(bestIdx, 1);
  }

  const returnCost = allDists[current]?.[depot] ?? Infinity;
  if (!Number.isFinite(returnCost)) {
    throw new Error(`No return path from ${current} to ${depot}`);
  }
  const returnPathNodes = reconstructPath(allParents[current], current, depot);
  routeLegs.push({
    from: current,
    to: depot,
    cost: Math.round(returnCost * 100) / 100,
    pathNodes: returnPathNodes,
  });
  totalCost += returnCost;
  route.push(depot);

  // Optional 2-Opt local search comparison on the closed stop sequence
  const twoOptResult = computeTwoOptRoute(route, allDists, allParents);

  return {
    route,
    totalCost: Math.round(totalCost * 100) / 100,
    routeLegs,
    depotDistances: allDists[depot] || {},
    twoOpt: twoOptResult,
  };
}

function computeTwoOptRoute(nnRoute, allDists, allParents) {
  // Collapse consecutive duplicate stops (e.g. Sector_E -> Sector_E) for 2-opt tour optimization
  const collapsed = [];
  for (const node of nnRoute) {
    if (collapsed.length === 0 || collapsed[collapsed.length - 1] !== node) {
      collapsed.push(node);
    }
  }
  if (collapsed.length <= 4) {
    const baselineCost = tourCost(collapsed, allDists);
    return {
      route: collapsed,
      totalCost: Math.round(baselineCost * 100) / 100,
      savings: 0,
      routeLegs: buildLegsFromRoute(collapsed, allDists, allParents),
    };
  }

  let best = collapsed.slice();
  let bestCost = tourCost(best, allDists);
  let improved = true;
  let iterations = 0;

  while (improved && iterations < 100) {
    improved = false;
    iterations += 1;
    for (let i = 1; i < best.length - 2; i++) {
      for (let k = i + 1; k < best.length - 1; k++) {
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, k + 1).reverse(),
          ...best.slice(k + 1),
        ];
        const candCost = tourCost(candidate, allDists);
        if (candCost + 1e-9 < bestCost) {
          best = candidate;
          bestCost = candCost;
          improved = true;
        }
      }
    }
  }

  const nnCost = tourCost(nnRoute, allDists);
  return {
    route: best,
    totalCost: Math.round(bestCost * 100) / 100,
    savings: Math.round(Math.max(0, nnCost - bestCost) * 100) / 100,
    routeLegs: buildLegsFromRoute(best, allDists, allParents),
  };
}

function tourCost(route, allDists) {
  let sum = 0;
  for (let i = 0; i < route.length - 1; i++) {
    sum += allDists[route[i]]?.[route[i + 1]] ?? Infinity;
  }
  return sum;
}

function buildLegsFromRoute(route, allDists, allParents) {
  const legs = [];
  for (let i = 0; i < route.length - 1; i++) {
    const from = route[i];
    const to = route[i + 1];
    const cost = allDists[from]?.[to] ?? 0;
    legs.push({
      from,
      to,
      cost: Math.round(cost * 100) / 100,
      pathNodes: reconstructPath(allParents[from], from, to),
    });
  }
  return legs;
}

function buildAdjacencyGraph(nodes, edges) {
  const graph = {};
  for (const node of nodes) {
    graph[node] = [];
  }
  for (const [u, v, w] of edges) {
    if (!graph[u]) graph[u] = [];
    if (!graph[v]) graph[v] = [];
    const weight = Number(w);
    graph[u].push([v, weight]);
    graph[v].push([u, weight]);
  }
  return graph;
}

function planDeliveryTrip({ parcels, nodes, edges, depot, capacity_kg, includeDpTable = true }) {
  const graph = buildAdjacencyGraph(nodes, edges);

  const t0 = performance.now();
  const { sorted: sortedParcels, comparisons, merges } = mergeSortParcels(parcels);
  const t1 = performance.now();

  const knapsackResult = knapsackSelectParcels(sortedParcels, capacity_kg, includeDpTable);
  const t2 = performance.now();

  const stops = knapsackResult.selected.map((p) => p.destination);
  const routingResult = nearestNeighborRoute(graph, depot, stops);
  const t3 = performance.now();

  const totalWeightKg = knapsackResult.selected.reduce(
    (acc, p) => acc + Number(p.weight_kg || 0),
    0
  );

  return {
    input_summary: {
      parcel_count: parcels.length,
      node_count: nodes.length,
      edge_count: edges.length,
      depot,
      capacity_kg: Number(capacity_kg),
    },
    sorted_parcels: sortedParcels,
    merge_sort_meta: {
      comparisons,
      merges,
    },
    selected_parcels: knapsackResult.selected,
    rejected_parcels: knapsackResult.rejected,
    max_dp_value: knapsackResult.maxValue,
    total_weight_kg: totalWeightKg,
    capacity_utilization_pct:
      capacity_kg > 0 ? Math.round((totalWeightKg / capacity_kg) * 1000) / 10 : 0,
    dp_table: knapsackResult.dp,
    dp_backtrack_steps: knapsackResult.backtrackSteps,
    route_nodes: routingResult.route,
    route_legs: routingResult.routeLegs,
    total_route_cost: routingResult.totalCost,
    depot_distances: routingResult.depotDistances,
    two_opt: routingResult.twoOpt,
    timings_ms: {
      merge_sort_ms: Number((t1 - t0).toFixed(4)),
      knapsack_dp_ms: Number((t2 - t1).toFixed(4)),
      routing_ms: Number((t3 - t2).toFixed(4)),
      total_ms: Number((t3 - t0).toFixed(4)),
    },
  };
}

/**
 * Deterministic PRNG for reproducible benchmark generation
 */
function createSeededRandom(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function runBenchmarks({ sizes = [10, 25, 50, 100, 200, 350, 500], capacity_kg = 35 } = {}) {
  const rand = createSeededRandom(42);
  const results = [];

  for (const rawN of sizes) {
    const n = Math.max(1, Math.min(2000, Math.floor(Number(rawN) || 10)));
    const nodeCap = Math.min(n, 80);
    const nodes = ["Depot"];
    for (let i = 0; i < nodeCap; i++) nodes.push(`N${i}`);

    const edges = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < Math.min(nodes.length, i + 5); j++) {
        const w = 1 + Math.floor(rand() * 20);
        edges.push([nodes[i], nodes[j], w]);
      }
    }

    const parcels = [];
    for (let i = 0; i < n; i++) {
      parcels.push({
        parcel_id: `PKT-${i}`,
        priority: 1 + Math.floor(rand() * 10),
        deadline_hr: Math.round((1.0 + rand() * 11.0) * 10) / 10,
        weight_kg: 1 + Math.floor(rand() * 8),
        value: 20 + Math.floor(rand() * 181),
        destination: nodes[1 + (i % (nodes.length - 1))],
      });
    }

    const plan = planDeliveryTrip({
      parcels,
      nodes,
      edges,
      depot: "Depot",
      capacity_kg,
      includeDpTable: false,
    });

    results.push({
      n_parcels: n,
      n_nodes: nodes.length,
      n_edges: edges.length,
      capacity_kg,
      selected_count: plan.selected_parcels.length,
      max_value: plan.max_dp_value,
      route_cost: plan.total_route_cost,
      merge_sort_ms: plan.timings_ms.merge_sort_ms,
      knapsack_dp_ms: plan.timings_ms.knapsack_dp_ms,
      routing_ms: plan.timings_ms.routing_ms,
      total_ms: plan.timings_ms.total_ms,
    });
  }

  return {
    capacity_kg,
    results,
    generated_at: new Date().toISOString(),
  };
}

module.exports = {
  mergeSortParcels,
  knapsackSelectParcels,
  dijkstra,
  nearestNeighborRoute,
  planDeliveryTrip,
  runBenchmarks,
};
