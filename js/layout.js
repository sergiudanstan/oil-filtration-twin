// Geometry and hydraulic graph of the concept machine (metres, Z up, x along the kettle row, +y = operator side).
// Single source for the 3D scene, the P&ID, the flow solver and the geometric checks of the FTO invariants.
// Dimensions are assumptions of this concept (illustrative, not a real product).
import { SPEC as C } from "./spec.js";

export const KETTLE_X = [-0.60, 0.00, 0.60];
export const KETTLE = { w: 0.50, d: 0.70, h: 0.85, y0: -0.35, y1: 0.35, oilZ: 0.70, vatZ: 0.45, litres: 20 };
export const KETTLES = [
  { id: 1, tag: "K1", name: "Kettle 1", profile: 0, x: KETTLE_X[0] },   // SUNFLOWER
  { id: 2, tag: "K2", name: "Kettle 2", profile: 1, x: KETTLE_X[1] },   // RAPESEED
  { id: 3, tag: "K3", name: "Kettle 3", profile: 3, x: KETTLE_X[2] },   // TALLOW
];
export const FU = { x0: 1.05, x1: 1.85, y0: -1.00, y1: -0.20, z0: 0.154, z1: 1.00 };       // filtration unit cabinet
export const SUMP = { x0: 1.10, x1: 1.48, y0: -0.96, y1: -0.62, z0: 0.20, z1: 0.52 };
export const CAB = { x0: 1.95, x1: 2.56, y0: -0.30, y1: 0.16, z0: 0, z1: 0.80 };            // control cabinet (kit enclosure)
export const SKID = { x0: -0.18, x1: 0.38, y0: -1.30, y1: -1.00, z0: 0, z1: 1.30, shelfZ: 0.26 };
export const FT_POS = [1.30, -1.25];    // fresh-oil tank (kit silo)
export const WT_POS = [2.30, -0.80];    // waste drum
export const SNS = { x: 0.10, y: -1.10, zc: 1.00, spoolMm: C.spool.lengthMm, neckDir: [1, 0, 0] };
SNS.inlet = [SNS.x, SNS.y, SNS.zc - SNS.spoolMm / 2000];
SNS.outlet = [SNS.x, SNS.y, SNS.zc + SNS.spoolMm / 2000];

// ---------------------------------------------------------------------------------------------- graph
// nodes: tanks (sources/sinks of fluid) and junctions. edges: pipes with polylines; kind decides what the check treats as the
// drain / return / sample branch. valve: id of the inline valve; pump: edge is a pump (flows only when running).
export const TANKS = new Set(["K1", "K2", "K3", "SUMP", "FRESH", "WASTE", "AIR"]);
export const NODES = {};
export const EDGES = [];
const node = (id, p) => { if (!NODES[id]) NODES[id] = p; };
function E(id, kind, from, to, dn, pts, extra = {}) {
  EDGES.push({ id, kind, from, to, dn, pts, ...extra });
  node(from, pts[0]); node(to, pts[pts.length - 1]);
}
for (const k of KETTLES) { const x = k.x, i = k.id;
  node(`K${i}`, [x, -0.35, 0.60]);
  // drain: vat bottom rear -> drain header HD (z 0.30) -> sump
  E(`D${i}`, "drain", `K${i}`, `HD${i}`, 40, [[x, -0.35, 0.40], [x, -0.62, 0.40], [x, -0.62, 0.30]], { valve: `D${i}`, valveAt: [x, -0.47, 0.40], valveAxis: "y" });
  // return: return header HR (z 0.80) -> return nozzle
  E(`R${i}`, "return", `HR${i}`, `K${i}`, 40, [[x, -0.74, 0.80], [x, -0.35, 0.80]], { valve: `R${i}`, valveAt: [x, -0.50, 0.80], valveAxis: "y" });
  // dedicated sample pickup (x - 0.10, z 0.58) and sample return (x + 0.10, z 0.72), own ports on the kettle
  E(`SP${i}`, "sample_pick", `K${i}`, `HSP${i}`, 15, [[x - 0.10, -0.35, 0.58], [x - 0.10, -0.90, 0.58]], { valve: `SP${i}`, valveAt: [x - 0.10, -0.52, 0.58], valveAxis: "y" });
  E(`SR${i}`, "sample_return", `HSR${i}`, `K${i}`, 15, [[x + 0.10, -0.90, 0.72], [x + 0.10, -0.35, 0.72]], { valve: `SR${i}`, valveAt: [x + 0.10, -0.60, 0.72], valveAxis: "y" });
}
E("HD12", "drain", "HD1", "HD2", 40, [[-0.60, -0.62, 0.30], [0.00, -0.62, 0.30]]);
E("HD23", "drain", "HD2", "HD3", 40, [[0.00, -0.62, 0.30], [0.60, -0.62, 0.30]]);
E("HD3S", "drain", "HD3", "SUMP", 40, [[0.60, -0.62, 0.30], [1.10, -0.62, 0.30]]);
E("SUC", "filter", "SUMP", "P1_IN", 32, [[1.48, -0.80, 0.30], [1.56, -0.80, 0.30]], { inline: { id: "ST1", at: [1.52, -0.80, 0.30], axis: "x" } });
E("P1", "pump", "P1_IN", "P1_OUT", 32, [[1.56, -0.80, 0.30], [1.66, -0.80, 0.46]], { pump: true });
E("DIS", "filter", "P1_OUT", "JD", 32, [[1.66, -0.80, 0.46], [1.66, -0.80, 0.70]], { inline: { id: "CV1", at: [1.66, -0.80, 0.58], axis: "z" } });
E("JD_F", "filter", "JD", "F1_IN", 32, [[1.66, -0.80, 0.70], [1.66, -0.80, 0.95], [1.78, -0.80, 0.95], [1.78, -0.50, 0.95], [1.78, -0.50, 0.80]]);
E("F1", "filter", "F1_IN", "F1_OUT", 32, [[1.78, -0.50, 0.80], [1.70, -0.50, 0.80]]);
E("F_JR", "filter", "F1_OUT", "JR", 32, [[1.70, -0.50, 0.80], [1.70, -0.74, 0.80], [1.30, -0.74, 0.80]]);
E("JR_HR3", "return", "JR", "HR3", 40, [[1.30, -0.74, 0.80], [0.60, -0.74, 0.80]]);
E("HR32", "return", "HR3", "HR2", 40, [[0.60, -0.74, 0.80], [0.00, -0.74, 0.80]]);
E("HR21", "return", "HR2", "HR1", 40, [[0.00, -0.74, 0.80], [-0.60, -0.74, 0.80]]);
E("POL", "polish", "JR", "SUMP", 25, [[1.30, -0.74, 0.80], [1.30, -0.74, 0.52]], { valve: "VPOL", valveAt: [1.30, -0.74, 0.66], valveAxis: "z" });
E("WST", "waste", "JD", "WASTE", 25, [[1.66, -0.80, 0.70], [2.20, -0.80, 0.70], [2.20, -0.80, 0.58]], { valve: "VW", valveAt: [1.98, -0.80, 0.70], valveAxis: "x" });
E("FRS", "fresh", "FRESH", "SUMP", 25, [[FT_POS[0], FT_POS[1], 0.22], [FT_POS[0], -0.96, 0.22]], { valve: "VF", valveAt: [FT_POS[0], -1.10, 0.22], valveAxis: "y" });
// sample branch (dedicated): kettle pickup valve -> pickup header -> P2 -> FI-S -> up through the oil sensor -> return header -> kettle return valve
E("HSP12", "sample_pick", "HSP1", "HSP2", 15, [[-0.70, -0.90, 0.58], [-0.10, -0.90, 0.58]]);
E("HSP2T", "sample_pick", "HSP2", "HSPT", 15, [[-0.10, -0.90, 0.58], [0.00, -0.90, 0.58]]);
E("HSP3T", "sample_pick", "HSP3", "HSPT", 15, [[0.50, -0.90, 0.58], [0.00, -0.90, 0.58]]);
E("HSPT_P2", "sample_pick", "HSPT", "P2_IN", 15, [[0.00, -0.90, 0.58], [0.00, -1.10, 0.58], [0.00, -1.10, 0.40], [0.03, -1.10, 0.40]]);
E("P2", "pump", "P2_IN", "P2_OUT", 15, [[0.03, -1.10, 0.40], [0.10, -1.10, 0.50]], { pump: true });
E("P2_JS", "sample", "P2_OUT", "JS", 15, [[0.10, -1.10, 0.50], [0.10, -1.10, 0.86]], { inline: { id: "FI201", at: [0.10, -1.10, 0.70], axis: "z" } });
E("AIR_JS", "air", "AIR", "JS", 10, [[0.42, -1.10, 0.86], [0.10, -1.10, 0.86]], { valve: "VAIR", valveAt: [0.26, -1.10, 0.86], valveAxis: "x" });
E("JS_SNS", "sample", "JS", "SNS_IN", 20, [[0.10, -1.10, 0.86], SNS.inlet]);
E("SNS", "sensor", "SNS_IN", "SNS_OUT", 18, [SNS.inlet, SNS.outlet]);       // the instrument itself: flow +Z
E("SNS_HSRT", "sample_return", "SNS_OUT", "HSR2", 15, [SNS.outlet, [0.10, -1.10, 1.16], [0.10, -0.90, 1.16], [0.10, -0.90, 0.72]]);
E("HSR21", "sample_return", "HSR2", "HSR1", 15, [[0.10, -0.90, 0.72], [-0.50, -0.90, 0.72]]);
E("HSR23", "sample_return", "HSR2", "HSR3", 15, [[0.10, -0.90, 0.72], [0.70, -0.90, 0.72]]);
// kettle sample-return stubs of K2 start at HSR2 (x 0.10), K1 at HSR1 (x -0.50), K3 at HSR3 (x 0.70): already defined by SR{i}
NODES.AIR = [0.42, -1.10, 0.86]; NODES.FRESH = [FT_POS[0], FT_POS[1], 0.22]; NODES.WASTE = [2.20, -0.80, 0.58]; NODES.SUMP = [1.30, -0.80, 0.40];
NODES.P1_IN = [1.56, -0.80, 0.30]; NODES.P1_OUT = [1.66, -0.80, 0.46];

export const VALVES = [
  ...KETTLES.map((k) => ({ id: `D${k.id}`, tag: `XV-10${k.id}`, kind: "drain", title: `Drain valve kettle ${k.id}` })),
  ...KETTLES.map((k) => ({ id: `R${k.id}`, tag: `XV-11${k.id}`, kind: "return", title: `Return valve kettle ${k.id}` })),
  ...KETTLES.map((k) => ({ id: `SP${k.id}`, tag: `XV-20${k.id}`, kind: "sample", title: `Sample pickup valve kettle ${k.id}` })),
  ...KETTLES.map((k) => ({ id: `SR${k.id}`, tag: `XV-21${k.id}`, kind: "sample", title: `Sample return valve kettle ${k.id}` })),
  { id: "VPOL", tag: "XV-121", kind: "main", title: "Polish (filter recirculation to sump)" },
  { id: "VW", tag: "XV-122", kind: "main", title: "Waste valve" },
  { id: "VF", tag: "XV-123", kind: "main", title: "Fresh-oil valve" },
  { id: "VAIR", tag: "XV-220", kind: "sample", title: "Air-purge valve (end of shift)" },
];
export const PUMPS = [{ id: "P1", tag: "P-101", title: "Main filtration pump", edge: "P1" }, { id: "P2", tag: "P-201", title: "Sample pump", edge: "P2" }];
export const SOURCES = { P1: "P1", P2: "P2", AIR: "AIR" };

// ---------------------------------------------------------------------------------------------- helpers
export const seglen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
export const edgeLen = (e) => e.pts.slice(1).reduce((s, p, i) => s + seglen(e.pts[i], p), 0);
export const edgeById = Object.fromEntries(EDGES.map((e) => [e.id, e]));
const boreAreaM2 = (dn) => Math.PI * Math.pow(({ 10: 0.0105, 15: 0.016, 18: 0.018, 20: 0.020, 25: 0.0256, 32: 0.0324, 40: 0.0372 }[dn] ?? dn / 1000) / 2, 2);
export const edgeVolumeMl = (e) => edgeLen(e) * boreAreaM2(e.dn) * 1e6;
const PUMP_VOL_ML = 100, FI_VOL_ML = 30;

// directed path (edge ids) from a tank to a target node following the edge direction; shortest by hops, first found
export function pathEdges(fromNode, toNode, filter = () => true) {
  const out = EDGES.filter(filter), prev = new Map([[fromNode, null]]), q = [fromNode];
  while (q.length) { const n = q.shift(); if (n === toNode) break;
    for (const e of out) if (e.from === n && !prev.has(e.to) && (!TANKS.has(n) || n === fromNode)) { prev.set(e.to, e); q.push(e.to); } }
  if (!prev.has(toNode)) return null;
  const path = []; for (let n = toNode; prev.get(n); n = prev.get(n).from) path.unshift(prev.get(n)); return path;
}
// dead volume of kettle k: oil between its pickup valve and the sensor inlet (valve position splits the stub)
export function deadVolumeMl(k) {
  const sp = edgeById[`SP${k}`], path = pathEdges(`K${k}`, "SNS_IN", (e) => e.kind === "sample_pick" || e.kind === "sample" || e.id === "P2");
  let ml = 0;
  for (const e of path) {
    let v = edgeVolumeMl(e);
    if (e.id === `SP${k}`) { const a = e.pts[0], b = e.pts[e.pts.length - 1], va = e.valveAt; v = v * (seglen(va, b) / seglen(a, b)); }
    ml += v; if (e.pump) ml += PUMP_VOL_ML;
    if (e.inline?.id === "FI201") ml += FI_VOL_ML;
  }
  return ml;
}
export const DEAD_VOLUME_ML = Object.fromEntries([1, 2, 3].map((k) => [k, deadVolumeMl(k)]));
export const V_DEAD_REGISTER_ML = Math.ceil(Math.max(...Object.values(DEAD_VOLUME_ML)) / 50) * 50;

// ---------------------------------------------------------------------------------------------- flow solver
// Open valves + running sources -> set of edge ids carrying flow. A source (pump edge or AIR) only delivers when a path through
// open edges reaches a tank downstream and a tank is reachable upstream (pumps); no tank on either side = dead head, no flow.
export function solveFlow(open, running) {
  const flow = new Set();
  const isOpen = (e) => (e.valve ? open.has(e.valve) : true) && (e.pump ? running.has(e.id) : true);   // pump edges flow only while their pump runs
  const outOf = new Map(), into = new Map();
  for (const e of EDGES) { if (!isOpen(e)) continue; (outOf.get(e.from) ?? outOf.set(e.from, []).get(e.from)).push(e); (into.get(e.to) ?? into.set(e.to, []).get(e.to)).push(e); }
  const down = (start) => { const seen = new Set([start]), edges = [], q = [start], sinks = [];
    while (q.length) { const n = q.shift(); for (const e of outOf.get(n) ?? []) { edges.push(e);
      if (TANKS.has(e.to)) { sinks.push(e.to); continue; } if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); } } }
    return { edges, sinks }; };
  const up = (start) => { const seen = new Set([start]), edges = [], q = [start], srcs = [];
    while (q.length) { const n = q.shift(); for (const e of into.get(n) ?? []) { edges.push(e);
      if (TANKS.has(e.from)) { srcs.push(e.from); continue; } if (!seen.has(e.from)) { seen.add(e.from); q.push(e.from); } } }
    return { edges, srcs }; };
  // keep only edges that lie on a path between a tank and the source: downstream edges must lead to a tank, upstream edges must start at one
  const toTank = (n, vis = new Set()) => { if (TANKS.has(n)) return true; if (vis.has(n)) return false; vis.add(n); return (outOf.get(n) ?? []).some((e) => toTank(e.to, vis)); };
  const fromTank = (n, vis = new Set()) => { if (TANKS.has(n)) return true; if (vis.has(n)) return false; vis.add(n); return (into.get(n) ?? []).some((e) => fromTank(e.from, vis)); };
  for (const id of running) {
    if (id === "GRAV") { for (const k of [1, 2, 3]) { const d = down(`K${k}`); d.edges.filter((e) => e.kind === "drain" && toTank(e.to)).forEach((e) => flow.add(e.id)); } continue; }   // drain by gravity, kettle above sump
    if (id === "AIR") { const d = down("AIR"); if (d.sinks.some((s) => /^K\d$/.test(s))) d.edges.filter((e) => toTank(e.to)).forEach((e) => flow.add(e.id)); continue; }
    const pe = edgeById[id]; if (!pe || !isOpen(pe)) continue;
    const d = down(pe.to), u = up(pe.from);
    if (!d.sinks.length || !u.srcs.length) continue;
    flow.add(pe.id);
    d.edges.filter((e) => toTank(e.to)).forEach((e) => flow.add(e.id));
    u.edges.filter((e) => fromTank(e.from)).forEach((e) => flow.add(e.id));
  }
  if (open.has("VF")) flow.add("FRS");        // fresh oil from its tank into the sump (transfer, no pump on the line)
  return flow;
}

// the kettle the sample branch is currently connected to (pickup valve open, return valve open, nothing else)
export function sampleKettle(open) {
  const p = [1, 2, 3].filter((k) => open.has(`SP${k}`)), r = [1, 2, 3].filter((k) => open.has(`SR${k}`));
  return p.length === 1 && r.length === 1 && p[0] === r[0] ? p[0] : null;
}

// ---------------------------------------------------------------------------------------------- invariants from geometry (used by tests and the page)
export function tankFreeReach(startNode) {
  const seen = new Set([startNode]), q = [startNode], tanks = new Set();
  while (q.length) { const n = q.shift(); for (const e of EDGES) if (e.from === n) { if (TANKS.has(e.to)) tanks.add(e.to); else if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); } } }
  return { nodes: seen, tanks };
}
export function geometricInvariants() {
  const sensor = edgeById.SNS, a = sensor.pts[0], b = sensor.pts[1];
  const axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...axis), up = axis.map((v) => v / len);
  const adj = EDGES.filter((e) => e.to === "SNS_IN" || e.from === "SNS_OUT" || e === sensor);
  const sensorNeighbourKinds = [...new Set(adj.map((e) => e.kind))].sort();
  const p2 = tankFreeReach("P2_OUT"), p1 = tankFreeReach("P1_OUT"), snsOut = tankFreeReach("SNS_OUT");
  return {
    upwardVertical: Math.abs(up[2] - 1) < 1e-9 && Math.abs(up[0]) < 1e-9 && Math.abs(up[1]) < 1e-9 && b[2] > a[2],
    axisLengthMm: len * 1000,
    sensorNeighbourKinds,
    dedicatedBranch: sensorNeighbourKinds.every((k) => ["sample", "sample_return", "sensor"].includes(k)),
    p2DischargeReachesPumpSuction: p2.nodes.has("P2_IN") || p2.nodes.has("P1_IN") || p2.tanks.has("SUMP"),
    sensorOutletTanks: [...snsOut.tanks].sort(), p2DischargeTanks: [...p2.tanks].sort(),
    p1DischargeReachesSensor: p1.nodes.has("SNS_IN") || p1.nodes.has("SNS_OUT"),
    kindsOnSensorPath: [...new Set(EDGES.filter((e) => snsOut.nodes.has(e.from) || e.from === "P2_OUT").map((e) => e.kind))].sort(),
  };
}
