const http = require("http");
const fs = require("fs");
const path = require("path");
const { planDeliveryTrip, runBenchmarks } = require("./engine");

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATASETS_DIR = path.join(ROOT_DIR, "datasets");
const OUTPUTS_DIR = path.join(ROOT_DIR, "outputs");
const HISTORY_FILE = path.join(OUTPUTS_DIR, "dispatch_history.json");

const PROTECTED_DATASETS = new Set(["small_dataset", "large_dataset"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function ensureDirectories() {
  if (!fs.existsSync(DATASETS_DIR)) fs.mkdirSync(DATASETS_DIR, { recursive: true });
  if (!fs.existsSync(OUTPUTS_DIR)) fs.mkdirSync(OUTPUTS_DIR, { recursive: true });
  if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  if (!fs.existsSync(HISTORY_FILE)) {
    fs.writeFileSync(HISTORY_FILE, "[]", "utf8");
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON payload"));
      }
    });
    req.on("error", reject);
  });
}

function sanitizeDatasetId(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, "")
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function listDatasets() {
  const files = fs
    .readdirSync(DATASETS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort((a, b) => {
      if (a === "small_dataset.json") return -1;
      if (b === "small_dataset.json") return 1;
      if (a === "large_dataset.json") return -1;
      if (b === "large_dataset.json") return 1;
      return a.localeCompare(b);
    });

  const items = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(DATASETS_DIR, file), "utf8");
      const data = JSON.parse(raw);
      const id = file.replace(/\.json$/i, "");
      items.push({
        id,
        filename: file,
        description: data.description || id,
        depot: data.depot || "Depot",
        capacity_kg: Number(data.capacity_kg || 15),
        node_count: Array.isArray(data.nodes) ? data.nodes.length : 0,
        edge_count: Array.isArray(data.edges) ? data.edges.length : 0,
        parcel_count: Array.isArray(data.parcels) ? data.parcels.length : 0,
        is_builtin: PROTECTED_DATASETS.has(id),
      });
    } catch {
      // Skip malformed json
    }
  }
  return items;
}

function readHistory() {
  try {
    const raw = fs.readFileSync(HISTORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendHistory(entry) {
  const history = readHistory();
  history.unshift(entry);
  const trimmed = history.slice(0, 30);
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(trimmed, null, 2), "utf8");
  return trimmed;
}

function validateDatasetPayload(body) {
  if (!body || typeof body !== "object") {
    throw new Error("Request body must be a JSON object.");
  }
  const nodes = body.nodes;
  const edges = body.edges;
  const parcels = body.parcels;
  const depot = body.depot;
  const capacity_kg = Number(body.capacity_kg);

  if (!Array.isArray(nodes) || nodes.length === 0) {
    throw new Error("Dataset must include a non-empty 'nodes' array.");
  }
  if (!depot || !nodes.includes(depot)) {
    throw new Error("Depot must be one of the nodes in the network.");
  }
  if (!Number.isFinite(capacity_kg) || capacity_kg < 0) {
    throw new Error("Capacity (kg) must be a non-negative number.");
  }
  if (!Array.isArray(edges)) {
    throw new Error("'edges' must be an array.");
  }
  if (!Array.isArray(parcels)) {
    throw new Error("'parcels' must be an array.");
  }
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length < 3) {
      throw new Error("Each edge must be [source, target, weight].");
    }
    const w = Number(edge[2]);
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(`Invalid negative or non-numeric edge weight on ${edge[0]} <-> ${edge[1]}.`);
    }
  }
  for (const p of parcels) {
    if (!p.parcel_id || !p.destination) {
      throw new Error("Each parcel requires 'parcel_id' and 'destination'.");
    }
    if (!nodes.includes(p.destination)) {
      throw new Error(`Parcel ${p.parcel_id} references unknown destination '${p.destination}'.`);
    }
  }
  return {
    description: String(body.description || "Custom Courier Network"),
    depot,
    capacity_kg: Math.floor(capacity_kg),
    nodes,
    edges: edges.map(([u, v, w]) => [String(u), String(v), Number(w)]),
    parcels: parcels.map((p) => ({
      parcel_id: String(p.parcel_id),
      priority: Number(p.priority ?? 5),
      deadline_hr: Number(p.deadline_hr ?? 4.0),
      weight_kg: Math.max(0, Math.floor(Number(p.weight_kg ?? 1))),
      value: Math.max(0, Math.floor(Number(p.value ?? 50))),
      destination: String(p.destination),
    })),
  };
}

function serveStatic(req, res, pathname) {
  let targetPath = pathname === "/" ? "/index.html" : pathname;
  targetPath = decodeURIComponent(targetPath);
  const safePath = path.normalize(targetPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    fs.createReadStream(fullPath).pipe(res);
  });
}

async function handleApi(req, res, urlObj) {
  const { pathname } = urlObj;
  const method = req.method.toUpperCase();

  try {
    if (method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, {
        status: "ok",
        runtime: `Node.js ${process.version}`,
        timestamp: new Date().toISOString(),
      });
    }

    if (method === "GET" && pathname === "/api/datasets") {
      return sendJson(res, 200, { datasets: listDatasets() });
    }

    if (method === "GET" && pathname.startsWith("/api/datasets/")) {
      const id = sanitizeDatasetId(pathname.slice("/api/datasets/".length));
      const filePath = path.join(DATASETS_DIR, `${id}.json`);
      if (!id || !fs.existsSync(filePath)) {
        return sendJson(res, 404, { error: "Dataset not found." });
      }
      const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return sendJson(res, 200, { id, is_builtin: PROTECTED_DATASETS.has(id), ...data });
    }

    if (method === "POST" && pathname === "/api/datasets") {
      const body = await readRequestBody(req);
      const id = sanitizeDatasetId(body.id || body.name || `custom_${Date.now()}`);
      if (!id) {
        return sendJson(res, 400, { error: "Please provide a valid scenario name." });
      }
      if (PROTECTED_DATASETS.has(id)) {
        return sendJson(res, 400, { error: "Built-in datasets cannot be overwritten." });
      }
      const validated = validateDatasetPayload(body);
      const filePath = path.join(DATASETS_DIR, `${id}.json`);
      fs.writeFileSync(filePath, JSON.stringify(validated, null, 2), "utf8");
      return sendJson(res, 201, {
        id,
        message: `Saved scenario '${id}.json'`,
        dataset: { id, is_builtin: false, ...validated },
      });
    }

    if (method === "DELETE" && pathname.startsWith("/api/datasets/")) {
      const id = sanitizeDatasetId(pathname.slice("/api/datasets/".length));
      if (!id || PROTECTED_DATASETS.has(id)) {
        return sendJson(res, 400, { error: "Cannot delete built-in datasets." });
      }
      const filePath = path.join(DATASETS_DIR, `${id}.json`);
      if (!fs.existsSync(filePath)) {
        return sendJson(res, 404, { error: "Dataset not found." });
      }
      fs.unlinkSync(filePath);
      return sendJson(res, 200, { deleted: id });
    }

    if (method === "POST" && pathname === "/api/plan") {
      const body = await readRequestBody(req);
      const validated = validateDatasetPayload(body);
      const result = planDeliveryTrip({
        parcels: validated.parcels,
        nodes: validated.nodes,
        edges: validated.edges,
        depot: validated.depot,
        capacity_kg: validated.capacity_kg,
        includeDpTable: body.include_dp_table !== false,
      });

      if (body.save_to_history) {
        const historyEntry = {
          id: `run_${Date.now()}`,
          timestamp: new Date().toISOString(),
          scenario_name: String(body.scenario_name || validated.description || "Ad-hoc Dispatch"),
          dataset_id: body.dataset_id || null,
          depot: validated.depot,
          capacity_kg: validated.capacity_kg,
          parcel_count: validated.parcels.length,
          selected_count: result.selected_parcels.length,
          selected_ids: result.selected_parcels.map((p) => p.parcel_id),
          total_weight_kg: result.total_weight_kg,
          max_dp_value: result.max_dp_value,
          route_nodes: result.route_nodes,
          total_route_cost: result.total_route_cost,
          two_opt_cost: result.two_opt ? result.two_opt.totalCost : result.total_route_cost,
          timings_ms: result.timings_ms,
          snapshot: validated,
        };
        appendHistory(historyEntry);
        result.saved_history_id = historyEntry.id;
      }

      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/benchmark") {
      const body = await readRequestBody(req);
      const sizes = Array.isArray(body.sizes) && body.sizes.length > 0
        ? body.sizes.map((s) => Math.max(5, Math.min(1000, Number(s) || 10)))
        : [10, 25, 50, 100, 200, 350, 500];
      const capacity_kg = Math.max(1, Math.min(200, Math.floor(Number(body.capacity_kg) || 35)));
      const report = runBenchmarks({ sizes, capacity_kg });
      return sendJson(res, 200, report);
    }

    if (method === "GET" && pathname === "/api/history") {
      return sendJson(res, 200, { history: readHistory() });
    }

    if (method === "DELETE" && pathname === "/api/history") {
      fs.writeFileSync(HISTORY_FILE, "[]", "utf8");
      return sendJson(res, 200, { cleared: true });
    }

    return sendJson(res, 404, { error: "API route not found." });
  } catch (err) {
    return sendJson(res, 400, { error: err.message || "Bad request" });
  }
}

ensureDirectories();

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (urlObj.pathname.startsWith("/api/")) {
    handleApi(req, res, urlObj);
    return;
  }
  serveStatic(req, res, urlObj.pathname);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Mini-Courier Planner Web Studio running at http://localhost:${PORT}`);
  });
}

module.exports = { server };
