// Concept twin of a frying-oil filtration machine with the oil sensor: 3D scene, HMI dock, P&ID. Replays precomputed deterministic runs.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { SPEC as C } from "./spec.js";
import { EDGES, VALVES, KETTLES, KETTLE, FU, SUMP, CAB, SKID, FT_POS, WT_POS, SNS, edgeLen, geometricInvariants, DEAD_VOLUME_ML, V_DEAD_REGISTER_ML } from "./layout.js";
import { simulate, T0_UTC } from "./sim.js";
import { SCENARIOS, SCENARIO_IDS } from "./scenarios.js";
import { PROFILES } from "./model.js";
import { PLC_STATES } from "./plc.js";
import { PARTS, ABOUT } from "./data.js";
import { createPid } from "./iso.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const S = { id: null, run: null, frames: [], t: 0, playing: false, speed: 16, flow: true, hidePanels: false, sel: null, objs: new Map(), pick: [], tab: "seq", reg: "mb", log: "ev", ready: false, errors: [] };
const IR = C.IR, HR = C.HR, FLAG_NAMES = Object.entries(C.FLAGS).sort((a, b) => a[1] - b[1]);
const STATE_NAME = (n) => C.STATES[n] ?? n;

// ------------------------------------------------------------------------------------------------ three
const canvas = $("c3d");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.localClippingEnabled = true;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.85;
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(2, 4, 3);
scene.add(sun, new THREE.HemisphereLight(0xfff1e6, 0x2a221c, 0.45));
const camera = new THREE.PerspectiveCamera(34, 1, 0.02, 60);
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true; controls.screenSpacePanning = true;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
const world = new THREE.Group(); world.rotation.x = -Math.PI / 2; scene.add(world);            // local frame: Z up, +y = operator side
const grid = new THREE.GridHelper(8, 80, 0x3a322c, 0x27211d); scene.add(grid);
new ResizeObserver(() => { const r = canvas.parentElement.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }).observe(canvas.parentElement);
const toScene = (p) => world.localToWorld(V(...p));

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.1, ...o });
const M = { steel: mat(0xb9bec4, { metalness: 0.75, roughness: 0.32 }), steelDark: mat(0x6f757c, { metalness: 0.7, roughness: 0.4 }), cab: mat(0xcfd3d8, { metalness: 0.55, roughness: 0.38 }),
  inner: mat(0x474c52, { metalness: 0.6, roughness: 0.5, side: THREE.BackSide }), black: mat(0x1d2125, { roughness: 0.6 }), panel: mat(0xe6e2dc, { transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  skid: mat(0x8c9299, { metalness: 0.6, roughness: 0.4 }), heater: mat(0x771111, { emissive: 0x000000 }), drum: mat(0x2f62b8, { roughness: 0.5 }), floor: mat(0x2a2521, { roughness: 0.9 }) };
const pipeCol = { main: 0xa8aeb5, smp: 0x9fb8c2, air: 0xc7c7cc };
const labelTex = (txt, col = "#ece6e1") => { const c = document.createElement("canvas"); c.width = 512; c.height = 96; const g = c.getContext("2d"); g.font = "600 40px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  const w = Math.min(500, g.measureText(txt).width + 30); g.fillStyle = "#151210e6"; g.strokeStyle = "#f0a05099"; g.lineWidth = 3; g.beginPath(); g.roundRect(256 - w / 2, 14, w, 68, 14); g.fill(); g.stroke(); g.fillStyle = col; g.fillText(txt, 256, 50); return new THREE.CanvasTexture(c); };
function label(txt, p, scale = 0.3, col) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(txt, col), depthTest: false, transparent: true })); s.position.set(...p); s.scale.set(scale * 1.4, scale * 1.4 * 96 / 512, 1); s.renderOrder = 10; world.add(s); return s; }
function register(obj, inst) { obj.traverse((o) => { if (o.isMesh) { o.userData.inst = inst; S.pick.push(o); } }); if (!S.objs.has(inst)) S.objs.set(inst, []); S.objs.get(inst).push(obj); }
function box(x0, y0, z0, x1, y1, z1, m, parent = world, inst) { const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); parent.add(o); if (inst) register(o, inst); return o; }
function cylZ(r, z0, z1, m, x, y, parent = world, seg = 28) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, z1 - z0, seg), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, (z0 + z1) / 2); parent.add(o); return o; }
function rod(a, b, r, m, parent = world, seg = 14) { const d = V(...b).sub(V(...a)), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), m); o.position.copy(V(...a).add(V(...b)).multiplyScalar(0.5)); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); parent.add(o); return o; }

// ------------------------------------------------------------------------------------------------ FabKit kits
const KITS = {};
const KITFILES = ["kit_coolant_pump_default", "kit_hydraulic_filter_default", "kit_butterfly_valve_wafer_small", "kit_solenoid_valve_2way_brass_small", "kit_check_valve_inline_default", "kit_valve_default", "kit_inline_flow_meter_default",
  "kit_heater_band_small", "kit_pressure_tank_small", "kit_tank_sight_glass_gauge_default", "kit_tank_filler_breather_cap_small", "kit_ultrasonic_level_sensor_default", "kit_hmi_panel_small", "kit_plc_rack_default", "kit_contactor_motor_starter_default",
  "kit_sheet_metal_enclosure_default", "kit_levelling_foot_default", "kit_castor_default"];
// place a kit: pos = base centre (or pipe axis point when axisOff is given), yaw about Z, axis = direction of the kit's x axis (pipe axis) in the world
function kit(name, { pos, yaw = 0, scale = 1, axis = "x", axisOff = 0, inst, mats }) {
  const src = KITS[name]; if (!src) { S.errors.push(`kit missing: ${name}`); return null; }
  const g0 = new THREE.Group(), g1 = new THREE.Group(), g2 = new THREE.Group(), inner = src.clone(true);
  const b = new THREE.Box3().setFromObject(inner), c = b.getCenter(V());
  inner.position.set(-c.x, -b.min.y, -c.z); g2.add(inner); g2.rotation.x = Math.PI / 2; g2.scale.setScalar(scale);
  if (axis === "y") g1.rotation.z = Math.PI / 2; else if (axis === "z") g1.rotation.y = -Math.PI / 2;
  g0.rotation.z = yaw; g1.add(g2); g0.add(g1);
  g0.position.set(pos[0], pos[1], pos[2] - (axis === "z" ? 0 : axisOff * scale)); world.add(g0);
  if (axisOff && axis !== "z") { /* clip the kit's own feet below the pipe axis so no stands float */ }
  g0.updateMatrixWorld(true);
  if (inst) register(g0, inst); return g0;
}
// pipe-mounted kit with its pipe axis on the line: the kit's pipe axis sits at pos (kit bbox centre in x/depth, axisOff above its base)
function inlineKit(name, p, axis, scale, axisOff, inst) {
  const g = kit(name, { pos: [p[0], p[1], axis === "z" ? p[2] - 0.0 : p[2]], axis, scale, axisOff, inst });
  if (g && axis === "z") { g.position.z = p[2] - (KIT_H[name] ?? 0.1) * scale / 2; }
  return g;
}
const KIT_H = {};

// ------------------------------------------------------------------------------------------------ build the machine
const dyn = { kettle: [], oil: [], elems: [], baskets: [], lamps: {}, dots: {}, pipes: {}, sump: null, led: null, sns: null, panels: [], sumpOil: null, snsLedMat: null, pumpFx: {} };
function buildKettle(k, i) {
  const g = new THREE.Group(); world.add(g); const x = k.x, w = KETTLE.w / 2, d = KETTLE.d / 2, z1 = KETTLE.h, I = `K${k.id}`;
  // lower cabinet is hollow with a glass front door, so the drain line from the vat floor is visible
  box(x - w, -d, 0.0, x + w, d, 0.02, M.steelDark, g, I); box(x - w, -d, 0.0, x + w, -d + 0.02, 0.45, M.cab, g, I);
  box(x - w, -d, 0.0, x - w + 0.02, d, 0.45, M.cab, g, I); box(x + w - 0.02, -d, 0.0, x + w, d, 0.45, M.cab, g, I); box(x - w, -d, 0.43, x + w, d, 0.45, M.cab, g, I);
  box(x - w, d - 0.07, 0.45, x + w, d, z1, M.cab, g, I); box(x - w, -d, 0.45, x + w, -d + 0.07, z1, M.cab, g, I);
  box(x - w, -d + 0.07, 0.45, x - w + 0.04, d - 0.07, z1, M.cab, g, I); box(x + w - 0.04, -d + 0.07, 0.45, x + w, d - 0.07, z1, M.cab, g, I);
  box(x - w + 0.04, -d + 0.07, 0.447, x + w - 0.04, d - 0.07, 0.452, M.inner, g);
  const glass = mat(0x2b3a44, { transparent: true, opacity: 0.38, roughness: 0.1, depthWrite: false }); box(x - w + 0.02, d - 0.012, 0.03, x + w - 0.02, d, 0.42, glass, g, I);
  box(x + w - 0.09, d, 0.22, x + w - 0.07, d + 0.03, 0.34, M.black, g);                                                                    // door handle
  // internal drain line: vat floor outlet -> rear drain port (z 0.40), visible through the glass door
  const dm = mat(0xb0b6bd, { metalness: 0.8, roughness: 0.3 }); cylZ(0.022, 0.436, 0.452, M.black, x, -0.15, g);
  rod([x, -0.15, 0.445], [x, -0.15, 0.40], 0.016, dm, g); rod([x, -0.15, 0.40], [x, -0.35, 0.40], 0.016, dm, g);
  // control strip: display, five knobs, indicator lamps
  box(x - w + 0.03, d, 0.58, x + w - 0.03, d + 0.03, 0.78, M.black, g, I);
  const lit = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.05), new THREE.MeshBasicMaterial({ color: 0x1a6b3a })); lit.position.set(x - 0.1, d + 0.031, 0.70); lit.rotation.x = Math.PI / 2; g.add(lit); dyn.kettle.push({ panel: lit });
  for (let n = 0; n < 5; n++) { const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 18), mat(n === 4 ? 0xc0392b : 0xd7dbe0, { metalness: 0.6 })); kn.position.set(x - 0.15 + n * 0.075, d + 0.04, 0.625); g.add(kn); }
  const lampM = new THREE.MeshBasicMaterial({ color: 0xfbbf24 }); for (let n = 0; n < 3; n++) { const lp = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), lampM); lp.position.set(x + 0.05 + n * 0.04, d + 0.033, 0.70); g.add(lp); }
  // oil, elements, basket, lid
  const oil = new THREE.Mesh(new THREE.PlaneGeometry(2 * (w - 0.045), 2 * (d - 0.075)), new THREE.MeshStandardMaterial({ color: 0xd9a23a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.93 })); oil.position.set(x, 0, KETTLE.oilZ); g.add(oil); dyn.oil.push(oil);
  const rods = [-0.1, 0.1].map((yy) => { const m = mat(0x7d1010, { emissive: 0x000000 }); const o = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 2 * (w - 0.05), 10), m); o.rotation.z = Math.PI / 2; o.position.set(x, yy, 0.50); g.add(o); return m; }); dyn.elems.push(rods);
  const bk = new THREE.Group(); bk.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.26, 0.2, 0.12)), new THREE.LineBasicMaterial({ color: 0xcfd3d8 })));
  const hd = rod([0, 0.1, 0.06], [0, 0.34, 0.12], 0.006, M.steel, bk); bk.position.set(x, 0.02, 0.64); g.add(bk); dyn.baskets.push(bk);
  const lid = new THREE.Group(); lid.position.set(x, -d + 0.07, z1); lid.rotation.x = 1.2; g.add(lid); box(-w + 0.04, 0, 0, w - 0.04, 2 * (d - 0.07), 0.012, M.cab, lid, I);
  label(`K${k.id}  ${PROFILES[k.profile].short}`, [x, 0.05, 1.16], 0.34);
}
function buildFU() {
  const x0 = FU.x0, x1 = FU.x1, y0 = FU.y0, y1 = FU.y1, z0 = FU.z0, z1 = FU.z1;
  box(x0, y0, z0, x1, y1, z0 + 0.02, M.steelDark, world, "FU");
  // frame posts + panels (panels hide-able)
  for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) box(px - 0.02, py - 0.02, z0, px + 0.02, py + 0.02, z1, M.steelDark, world, "FU");
  for (const z of [z0, z1 - 0.02]) { box(x0, y0 - 0.02, z, x1, y0 + 0.02, z + 0.02, M.steelDark, world); box(x0, y1 - 0.02, z, x1, y1 + 0.02, z + 0.02, M.steelDark, world); box(x0 - 0.02, y0, z, x0 + 0.02, y1, z + 0.02, M.steelDark, world); box(x1 - 0.02, y0, z, x1 + 0.02, y1, z + 0.02, M.steelDark, world); }
  const P = (a) => { dyn.panels.push(a); return a; };
  P(box(x0, y1 - 0.003, z0 + 0.02, x1, y1 + 0.003, z1, M.panel)); P(box(x1 - 0.003, y0, z0 + 0.02, x1 + 0.003, y1, z1, M.panel)); P(box(x0, y0 - 0.003, z0 + 0.02, x1, y0 + 0.003, z1, M.panel)); P(box(x0, y0, z1 - 0.003, x1, y1, z1 + 0.003, M.panel));
  P(box(x0 - 0.003, y0, z0 + 0.02, x0 + 0.003, y1, z1, M.panel));
  // sump (open tank) with oil
  const s = SUMP, wall = 0.012;
  box(s.x0, s.y0, s.z0, s.x1, s.y1, s.z0 + wall, M.steel, world, "SUMP"); box(s.x0, s.y0, s.z0, s.x1, s.y0 + wall, s.z1, M.steel, world, "SUMP"); box(s.x0, s.y1 - wall, s.z0, s.x1, s.y1, s.z1, M.steel, world, "SUMP");
  box(s.x0, s.y0, s.z0, s.x0 + wall, s.y1, s.z1, M.steel, world, "SUMP"); box(s.x1 - wall, s.y0, s.z0, s.x1, s.y1, s.z1, M.steel, world, "SUMP");
  const so = new THREE.Mesh(new THREE.PlaneGeometry(s.x1 - s.x0 - 2 * wall, s.y1 - s.y0 - 2 * wall), new THREE.MeshStandardMaterial({ color: 0xd9a23a, roughness: 0.15, transparent: true, opacity: 0.9 })); so.position.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z0 + wall); world.add(so); dyn.sumpOil = so;
  label("T-101 sump", [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2 + 0.05, s.z1 + 0.12], 0.22);
  // strainer (procedural)
  const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 20), M.steel); st.rotation.z = Math.PI / 2; st.position.set(1.52, -0.80, 0.30); world.add(st); register(st, "ST1");
  // castors
  for (const [cx, cy] of [[x0 + 0.08, y0 + 0.08], [x1 - 0.08, y0 + 0.08], [x0 + 0.08, y1 - 0.08], [x1 - 0.08, y1 - 0.08]]) kit("kit_castor_default", { pos: [cx, cy, 0], scale: 1.0, inst: "FU" });
  // pumps, filter, valves, instruments
  kit("kit_coolant_pump_default", { pos: [1.64, -0.80, 0.20], scale: 1.45, inst: "P1", yaw: 0 });
  kit("kit_hydraulic_filter_default", { pos: [1.74, -0.50, 0.26], scale: 1.5, inst: "F1" });
  kit("kit_check_valve_inline_default", { pos: [1.66, -0.80, 0.58], axis: "z", scale: 0.6, inst: "CV1" });
  kit("kit_tank_sight_glass_gauge_default", { pos: [1.30, -0.60, 0.30], yaw: Math.PI, scale: 1.0, inst: "SUMP" });
  kit("kit_ultrasonic_level_sensor_default", { pos: [1.30, -0.80, 0.52], scale: 1.0, inst: "SUMP" });
  kit("kit_tank_filler_breather_cap_small", { pos: [1.42, -0.90, 0.52], scale: 0.7, inst: "SUMP" });
  kit("kit_hmi_panel_small", { pos: [1.45, y1 + 0.03, 0.62], yaw: Math.PI, scale: 1.0, inst: "HMI" });
  label("FU  filtration unit", [(x0 + x1) / 2, y1 + 0.06, z1 + 0.2], 0.4); label("P-101", [1.64, -0.80, 0.58], 0.16); label("F-101", [1.74, -0.50, 0.95], 0.16);
}
function buildPipes() {
  for (const e of EDGES) {
    if (e.kind === "sensor") continue;
    const r = { 40: 0.021, 32: 0.017, 25: 0.0135, 20: 0.011, 15: 0.0105, 10: 0.007 }[e.dn] ?? 0.012, g = new THREE.Group(), col = pipeCol[e.kind.startsWith("sample") || e.kind === "sample" ? "smp" : e.kind === "air" ? "air" : "main"];
    const m = new THREE.MeshStandardMaterial({ color: col, metalness: 0.75, roughness: 0.3, emissive: 0x000000 });
    e.pts.slice(1).forEach((p, i) => rod(e.pts[i], p, r, m, g)); e.pts.slice(1, -1).forEach((p) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m); s.position.set(...p); g.add(s); });
    world.add(g); register(g, e.valve ?? e.id); dyn.pipes[e.id] = { mat: m, kind: e.kind, valve: e.valve };
    if (/^(D|R|SP|SR)\d$/.test(e.id)) { const pt = /^(D|SP)/.test(e.id) ? e.pts[0] : e.pts[e.pts.length - 1], fm = mat({ D: 0xc0392b, R: 0xf0a050, SP: 0x22d3ee, SR: 0x3aa8b8 }[e.id.replace(/\d/, "")], { metalness: 0.4 });
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.9, r * 1.9, 0.014, 24), fm); fl.position.set(pt[0], pt[1] + 0.005, pt[2]); world.add(fl); register(fl, e.valve);
      if (e.id.endsWith("2")) label({ D: "drain", R: "return", SP: "pickup", SR: "smp. return" }[e.id.replace(/\d/, "")], [pt[0], pt[1] + 0.13, pt[2] + 0.045], 0.1); }
    // flow dots
    const len = edgeLen(e), n = Math.max(3, Math.ceil(len / 0.07)), geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pt = new THREE.Points(geo, new THREE.PointsMaterial({ color: e.kind.startsWith("sample") || e.kind === "sample" ? 0x22d3ee : e.kind === "air" ? 0xffffff : 0xffb347, size: 0.022, sizeAttenuation: true, depthTest: false })); pt.visible = false; pt.renderOrder = 6; pt.frustumCulled = false; world.add(pt);
    dyn.dots[e.id] = { pt, n, len, pts: e.pts, seg: e.pts.slice(1).map((p, i) => [e.pts[i], p, Math.hypot(p[0] - e.pts[i][0], p[1] - e.pts[i][1], p[2] - e.pts[i][2])]) };
  }
}
function buildValves() {
  for (const v of VALVES) {
    const e = EDGES.find((x) => x.valve === v.id), ax = e.valveAxis, big = v.kind === "drain" || v.kind === "return";
    const p = e.valveAt;
    if (big) kit("kit_butterfly_valve_wafer_small", { pos: p, axis: ax, scale: 0.8, axisOff: 0.0, inst: v.id });
    else kit("kit_solenoid_valve_2way_brass_small", { pos: p, axis: ax, scale: v.kind === "main" ? 1.0 : 0.85, inst: v.id });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 10), new THREE.MeshBasicMaterial({ color: 0x5a1f1f })); lamp.position.set(p[0], p[1], p[2] + 0.11); world.add(lamp); dyn.lamps[v.id] = lamp;
  }
}
function buildSkid() {
  const s = SKID, m = M.skid;
  for (const [x, y] of [[s.x0, s.y1], [s.x1, s.y1], [s.x0, s.y0], [s.x1, s.y0]]) box(x - 0.02, y - 0.02, 0, x + 0.02, y + 0.02, s.z1, m, world, "SKID");
  for (const z of [s.shelfZ, s.z1 - 0.02]) { box(s.x0, s.y0 - 0.02, z, s.x1, s.y0 + 0.02, z + 0.02, m, world, "SKID"); box(s.x0, s.y1 - 0.02, z, s.x1, s.y1 + 0.02, z + 0.02, m, world, "SKID"); box(s.x0 - 0.02, s.y0, z, s.x0 + 0.02, s.y1, z + 0.02, m, world, "SKID"); box(s.x1 - 0.02, s.y0, z, s.x1 + 0.02, s.y1, z + 0.02, m, world, "SKID"); }
  box(s.x0, s.y0, s.shelfZ, s.x1, s.y1, s.shelfZ + 0.015, M.steelDark, world, "SKID");
  box(s.x0, s.y0 - 0.005, s.shelfZ + 0.02, s.x1, s.y0 + 0.005, s.z1 - 0.02, mat(0x6f757c, { metalness: 0.5, transparent: true, opacity: 0.35 }), world, "SKID");     // back plate
  kit("kit_coolant_pump_default", { pos: [0.05, -1.10, s.shelfZ + 0.015], scale: 1.2, inst: "P2" });
  kit("kit_inline_flow_meter_default", { pos: [0.10, -1.10, 0.70], axis: "z", scale: 0.7, inst: "FI201" });
  for (const z of [0.78, 0.62]) kit("kit_heater_band_small", { pos: [0.10, -1.10, z], scale: 0.5, inst: "SKID" });
  label("SAMPLE SKID", [0.10, -1.10, s.z1 + 0.1], 0.3); label("P-201", [0.05, -1.10, 0.52], 0.14);
  label("oil sensor  flow up", [0.30, -1.10, 1.17], 0.26, "#8be9fb");
}
async function buildSensor(loader) {
  const g = new THREE.Group(); g.position.set(SNS.x, SNS.y, SNS.zc);
  try {
    const gl = await loader.loadAsync("./assets/sensor/oil_sensor.glb"); const o = gl.scene; o.rotation.set(0, 0, 0);     // GLB frame: Z up, metres, flow +Z, neck along +X
    // the GLB is Z-up; three's glTF loader keeps it as is, the world group is Z-up too
    o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.metalness = 0.8; m.material.roughness = 0.35; m.userData.inst = "SNS"; S.pick.push(m); } });
    g.add(o);
  } catch (e) { S.errors.push("sensor glb: " + e.message); const sp = cylZ(0.012, -0.07, 0.07, M.steel, 0, 0, g); register(sp, "SNS"); box(0.012, -0.028, -0.03, 0.2, 0.028, 0.03, M.steel, g, "SNS"); }
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 }); const led = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), ledMat); led.position.set(0.17, -0.032, 0.0); g.add(led);
  world.add(g); dyn.sns = g; dyn.snsLedMat = ledMat; register(g, "SNS");
}
function buildControl() {
  const c = CAB, cx = (c.x0 + c.x1) / 2; kit("kit_sheet_metal_enclosure_default", { pos: [cx, (c.y0 + c.y1) / 2, 0], yaw: Math.PI, scale: 1.0, inst: "PLC" });
  const encl = S.objs.get("PLC")?.[0]; if (encl) { dyn.encl = encl; encl.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.userData.m0 = { t: o.material.transparent, op: o.material.opacity, dw: o.material.depthWrite }; } }); }
  box(c.x0 + 0.03, -0.285, 0.08, c.x1 - 0.03, -0.272, 0.76, mat(0xe8a23c, { roughness: 0.6 }), world, "PLC");        // mounting plate
  kit("kit_plc_rack_default", { pos: [2.19, -0.20, 0.58], yaw: Math.PI, scale: 1.0, inst: "PLC" });
  box(2.38, -0.25, 0.58, 2.50, -0.272, 0.70, mat(0x2f8f4e, { roughness: 0.5 }), world, "PLC"); label("PSU 24 V", [2.44, -0.2, 0.76], 0.12);                    // 24 V power supply
  kit("kit_contactor_motor_starter_default", { pos: [2.06, -0.22, 0.38], yaw: Math.PI, scale: 1.0, inst: "PLC" }); kit("kit_contactor_motor_starter_default", { pos: [2.30, -0.22, 0.38], yaw: Math.PI, scale: 1.0, inst: "PLC" });
  box(2.00, -0.268, 0.17, 2.52, -0.248, 0.185, mat(0x9aa0a6, { metalness: 0.6 }), world, "PLC");                                                              // DIN rail
  for (let n = 0; n < 16; n++) box(2.01 + n * 0.032, -0.272, 0.185, 2.036 + n * 0.032, -0.236, 0.245, mat([0x8a6d3b, 0x2f62b8, 0x8a6d3b, 0x3a9a50][n % 4], { roughness: 0.6 }), world, "PLC");   // terminal blocks
  label("terminals", [2.26, -0.2, 0.30], 0.1);
  label("PLC-1  control cabinet", [cx, (c.y0 + c.y1) / 2, c.z1 + 0.12], 0.4);
}
function buildTanks() {
  kit("kit_pressure_tank_small", { pos: [FT_POS[0], FT_POS[1], 0.0], scale: 1.0, inst: "FT" }); label("T-102 fresh oil", [FT_POS[0], FT_POS[1], 0.95], 0.3);
  const dr = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.58, 32), M.drum); dr.rotation.x = Math.PI / 2; dr.position.set(WT_POS[0], WT_POS[1], 0.29); world.add(dr); register(dr, "WT"); label("T-103 waste", [WT_POS[0], WT_POS[1], 0.72], 0.26);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), M.floor); fl.position.set(1.0, -0.4, -0.002); world.add(fl);
}

async function init() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const prog = (() => { let n = 0; return () => { $("loading").textContent = `Loading model ... ${++n} / ${KITFILES.length + 1}`; }; })();
  await Promise.all(KITFILES.map(async (n) => { try { const gl = await loader.loadAsync(`./assets/components/${n}.glb`); KITS[n] = gl.scene; } catch (e) { S.errors.push(`kit ${n}: ${e.message}`); } prog(); }));
  KETTLES.forEach(buildKettle); buildFU(); buildPipes(); buildValves(); buildSkid(); await buildSensor(loader); buildControl(); buildTanks(); prog();
  buildUi(); await loadScenario(new URLSearchParams(location.search).get("scn") || "normal"); preset("overview"); S.ready = true; $("loading").classList.add("hidden");
}

// ------------------------------------------------------------------------------------------------ presets
const PRESETS = { overview: { label: "Overview", p: [-1.3, 3.4, 2.2], t: [0.9, -0.5, 0.5] }, kettles: { label: "Kettles", p: [0.0, 2.7, 1.6], t: [0.0, -0.3, 0.55] },
  fu: { label: "Filtration unit", p: [2.5, 2.0, 1.7], t: [1.5, -0.6, 0.5], panels: true }, sensor: { label: "Sensor branch", p: [0.16, -0.30, 1.22], t: [0.15, -1.10, 0.98] },
  skid: { label: "Sample skid", p: [0.9, 0.4, 1.5], t: [0.1, -1.0, 0.75] }, rear: { label: "Kettle rear", p: [0.0, -2.1, 1.35], t: [0.0, -0.55, 0.55] }, top: { label: "Top view", p: [0.9, -0.38, 4.3], t: [0.9, -0.4, 0] } };
function preset(k) { const p = PRESETS[k]; camera.position.copy(toScene(p.p)); controls.target.copy(toScene(p.t)); camera.up.set(0, 1, 0); if (k === "top") camera.up.set(0, 0, -1); controls.update(); if (p.panels && !S.hidePanels) setPanels(true); S.preset = k; }
function setPanels(h) { S.hidePanels = h; dyn.panels.forEach((o) => { o.visible = !h; });
  dyn.encl?.traverse((o) => { if (o.isMesh) { const m0 = o.userData.m0; o.material.transparent = h ? true : m0.t; o.material.opacity = h ? 0.12 : m0.op; o.material.depthWrite = h ? false : m0.dw; } }); $("tPanels").classList.toggle("on", h); }

// ------------------------------------------------------------------------------------------------ frame application
const oilColor = (tpm, cf) => cf > 0.5 ? new THREE.Color(0xa8d8e8) : new THREE.Color(0xe0aa3c).lerp(new THREE.Color(0x3a2210), Math.min(1, tpm / 34));
let lastIdx = -1;
function applyFrame(t) {
  S.t = Math.max(0, Math.min(S.run.meta.duration, t)); const i = Math.min(S.frames.length - 1, Math.floor(S.t)), f = S.frames[i]; S.f = f; S.i = i;
  f.k.forEach((k, n) => { const col = oilColor(k.tpm, k.cf); dyn.oil[n].material.color.copy(col); dyn.oil[n].position.z = KETTLE.vatZ + 0.04 + (KETTLE.oilZ - KETTLE.vatZ - 0.04) * Math.min(1, k.L / 20); dyn.oil[n].visible = k.L > 0.2;
    const hot = Math.max(0, Math.min(1, (k.T - 60) / 115)); dyn.elems[n].forEach((m) => m.emissive.setRGB(hot * 0.9, hot * 0.1, 0)); dyn.baskets[n].position.z = k.frying ? 0.64 : 0.98; dyn.kettle[n].panel.material.color.set(k.frying ? 0x1a6b3a : f.plc.kettle === n + 1 && f.phase !== "idle" ? 0xb8860b : 0x444444); });
  const sc = Math.min(1, f.sump.L / 45), s = SUMP; dyn.sumpOil.position.z = s.z0 + 0.012 + (s.z1 - s.z0 - 0.03) * sc; dyn.sumpOil.visible = f.sump.L > 0.3; dyn.sumpOil.material.color.copy(oilColor(f.sump.tpm, 0));
  const op = new Set(f.open); for (const [id, l] of Object.entries(dyn.lamps)) l.material.color.setHex(op.has(id) ? 0x4ade80 : 0x5a1f1f);
  const fl = new Set(f.flow);
  for (const [id, p] of Object.entries(dyn.pipes)) { const on = fl.has(id); p.mat.emissive.setHex(on && S.flow ? (p.kind === "air" ? 0x444444 : p.kind.startsWith("sample") ? 0x0e5560 : 0x5a3300) : p.valve && op.has(p.valve) ? 0x0a3015 : 0); }
  const ph = (t * 0.6) % 1; for (const [id, d] of Object.entries(dyn.dots)) { const on = fl.has(id) && S.flow; d.pt.visible = on; if (!on) continue; const pos = d.pt.geometry.attributes.position;
    for (let j = 0; j < d.n; j++) { let s0 = (((j / d.n) + ph) % 1) * d.len, k = 0; while (k < d.seg.length - 1 && s0 > d.seg[k][2]) { s0 -= d.seg[k][2]; k++; } const [a, b, l] = d.seg[k], u = l > 0 ? Math.min(1, s0 / l) : 0; pos.setXYZ(j, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u); } pos.needsUpdate = true; }
  const st = f.sens.state; dyn.snsLedMat.color.setHex({ 0: 0x666666, 1: 0x4ade80, 2: 0x60a5fa, 3: 0xfbbf24, 4: 0x4ade80, 5: 0xff5c5c, 6: 0xc084fc, 7: 0xff5c5c }[st] ?? 0x888888);
  renderUi(f);
}

// ------------------------------------------------------------------------------------------------ HMI
const val = (f, n) => { const r = IR.find((x) => x.name === n); const raw = f.ir[r.offset]; return (r.type === "int16" && raw > 32767 ? raw - 65536 : raw) * r.scale; };
const fl = (f, n) => ((f.ir[IR.find((x) => x.name === "STATUS_FLAGS").offset] >> C.FLAGS[n]) & 1) === 1;
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const utc = (t) => new Date(T0_UTC + t * 1000).toISOString().slice(11, 19);
function kettleStatus(f, n) { const k = f.k[n], id = n + 1;
  if (f.plc.state === 4 && f.plc.kettle === id) return ["LOCKED OUT", "bad"];
  if (k.cf > 0.5) return ["BOIL-OUT", "info"]; if (k.L < 1) return ["EMPTY", "off"];
  if (f.job === `K${id}`) return [f.phase, f.phase === "SAMPLE" ? "info" : f.phase === "DISCARD" ? "bad" : "warn"];
  if (k.frying) return ["FRYING", "ok"]; return ["HOLD", "off"]; }
function lastResult(t, id) { const rs = S.run.meta.results.filter((r) => r.t <= t && r.kettle === id && r.valid); return rs[rs.length - 1]; }
function renderKettles(f) {
  $("hmiK").innerHTML = f.k.map((k, n) => { const id = n + 1, r = lastResult(f.t, id), lim = val(f, "TPM_LATCHED") * 0 + C.control.limitDefault, [st, cls] = kettleStatus(f, n);
    const tpm = r ? r.tpm : null, over = r && r.discard, inv = r && r.water;
    return `<div class="kcard ${S.sel === `K${id}` ? "sel" : ""}" data-k="${id}"><div class="top"><b>K${id} ${PROFILES[KETTLES[n].profile].short}</b><span class="chip ${cls}">${esc(st)}</span></div>
      <div class="top"><span class="big" style="color:${over ? "#ff8b8b" : inv ? "#fde68a" : "#ece6e1"}">${tpm === null ? "--" : tpm.toFixed(1)} <small class="dim">% TPM</small></span><span class="dim">${k.T.toFixed(0)} C | ${k.L.toFixed(0)} L | ${k.cooks} cycles</span></div>
      <div class="limbar"><i style="width:${Math.min(100, (tpm ?? 0) / 40 * 100)}%;background:${over ? "#ff5c5c" : "#4ade80"}"></i><u style="left:${lim / 40 * 100}%"></u></div>
      <div class="dim" style="font-size:11px">${r ? `latched ${mmss(r.t)}${over ? " - <b style='color:#ff8b8b'>DISCARD</b>" : ""}${inv ? " - invalid (water)" : ""}${r.torn ? " - <b style='color:#ff8b8b'>TORN FILTER</b>" : ""}` : "no result yet"} | limit ${lim.toFixed(1)} %</div></div>`; }).join("");
}
const COLS = ["#f0a050", "#22d3ee", "#c084fc"];
function renderTrend(f) {
  const cv = $("trend"), r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); if (r.width < 10) return;
  if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); const W = r.width, H = r.height, L = 34, B = 18, Tt = 8, R = 8, dur = S.run.meta.duration || 1;
  g.clearRect(0, 0, W, H); const X = (t) => L + (W - L - R) * t / dur, Y = (v) => H - B - (H - B - Tt) * v / 40;
  g.font = "10px system-ui"; g.fillStyle = "#b3a89f"; g.strokeStyle = "#2c2622"; g.lineWidth = 1;
  for (const v of [0, 10, 20, 30, 40]) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(W - R, Y(v)); g.stroke(); g.fillText(v, 8, Y(v) + 3); }
  for (let t = 0; t <= dur; t += Math.max(60, Math.ceil(dur / 8 / 60) * 60)) g.fillText(mmss(t), X(t) - 10, H - 4);
  g.setLineDash([5, 4]); g.strokeStyle = "#ff5c5c"; g.beginPath(); g.moveTo(L, Y(24)); g.lineTo(W - R, Y(24)); g.stroke(); g.setLineDash([]); g.fillStyle = "#ff8b8b"; g.fillText("limit 24 %", W - 62, Y(24) - 3);
  S.frames.forEach((_, i) => {}); for (let n = 0; n < 3; n++) {
    g.strokeStyle = COLS[n] + "88"; g.lineWidth = 1.2; g.beginPath(); S.frames.forEach((fr, i) => { if (i % 4 && i !== S.frames.length - 1) return; const x = X(fr.t), y = Y(fr.k[n].tpm); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    const rs = S.run.meta.results.filter((q) => q.kettle === n + 1 && q.valid); g.fillStyle = COLS[n];
    for (const q of rs) { const x = X(q.t), y = Y(q.tpm); g.globalAlpha = q.t <= f.t ? 1 : 0.28; g.beginPath(); if (q.water) { g.rect(x - 4, y - 4, 8, 8); } else g.arc(x, y, 4.5, 0, 7); g.fill(); if (q.discard) { g.strokeStyle = "#ff5c5c"; g.lineWidth = 2; g.stroke(); } g.globalAlpha = 1; }
    g.fillStyle = COLS[n]; g.fillText(`K${n + 1}`, L + 4 + n * 30, Tt + 8);
  }
  g.strokeStyle = "#ece6e1"; g.lineWidth = 1; g.beginPath(); g.moveTo(X(f.t), Tt); g.lineTo(X(f.t), H - B); g.stroke();
}
const regRow = (a, name, raw, v, unit, chg) => `<tr class="${chg ? "chg" : ""}"><td>${a}</td><td>${name}</td><td class="n">${raw}</td><td class="n">${v}${unit ? " " + unit : ""}</td></tr>`;
function renderRegs(f) {
  const prev = S.frames[Math.max(0, S.i - 1)];
  let h = `<table class="reg"><tr class="sec"><td colspan="4">sensor outputs</td></tr>`;
  for (const r of IR) { const raw = f.ir[r.offset], v = (r.type === "int16" && raw > 32767 ? raw - 65536 : raw) * r.scale; h += regRow(`#${r.offset}`, r.name, raw, r.name === "STATUS_FLAGS" ? "0x" + raw.toString(16).padStart(4, "0") : r.name === "FW_VERSION" ? `${raw >> 8}.${raw & 255}` : (r.scale === 1 ? v : v.toFixed(r.scale < 0.01 ? 2 : 1)), r.unit === "bitfield" || r.unit === "enum" || r.unit === "u8.u8" || r.unit === "counter" || r.unit === "idx" ? "" : r.unit, raw !== prev.ir[r.offset]); }
  h += `<tr class="sec"><td colspan="4">settings written by the PLC</td></tr>`;
  for (const r of HR) { const raw = f.hr[r.offset]; h += regRow(`#${r.offset}`, r.name, raw, (raw * r.scale).toFixed(r.scale < 1 ? 1 : 0), r.unit === "enum" || r.unit === "counter" || r.unit === "id" ? "" : r.unit, raw !== prev.hr[r.offset]); }
  const bad = ["COLD_FAT_LOCKOUT", "TORN_FILTER", "TPM_OVER_LIMIT", "OVERTEMP", "FOULING", "WATER_IN_OIL", "AERATION_TIMEOUT"];
  const flags = FLAG_NAMES.map(([n, b]) => `<span class="chip ${fl(f, n) ? (bad.includes(n) ? "bad" : "ok") : "off"}">${b} ${n}</span>`).join("");
  $("hmiR").innerHTML = `<div style="margin-bottom:4px"><span class="dim">STATE</span> <span class="chip info">${val(f, "STATE")} ${esc(STATE_NAME(val(f, "STATE")))}</span> <span class="dim">MEDIUM</span> <span class="chip info">${val(f, "MEDIUM_CLASS")} ${esc(C.MEDIUM[val(f, "MEDIUM_CLASS")])}</span><br>${flags}</div>` + h + "</table>";
}
function renderLog(f) {
  if (S.log === "ev") { const ev = S.run.events.filter((e) => e.t <= f.t).slice(-60).reverse(); $("hmiL").innerHTML = ev.map((e) => `<div class="logrow ${e.sev}"><span class="t mono">${mmss(e.t)}</span><span>${esc(e.text)}</span></div>`).join("") || `<span class="dim">no events yet</span>`; }
  else { const h = S.run.haccp.filter((x) => x.t <= f.t).reverse(); $("hmiL").innerHTML = `<div class="dim" style="font-size:11px;margin-bottom:3px">HACCP record, no personal data (GDPR Art. 5): ${C.haccpFields.join(", ")}</div><table class="haccp"><tr><th>utc_timestamp</th><th>kettle</th><th>TPM %</th><th>T C</th><th>flags</th><th>profile</th></tr>${h.map((x) => `<tr><td>${new Date(x.utc).toISOString().slice(0, 19)}Z</td><td>${x.kettle_id}</td><td>${x.tpm_latched_pct.toFixed(2)}</td><td>${x.oil_temp_c}</td><td>0x${x.status_flags.toString(16).padStart(4, "0")}</td><td>${x.oil_profile_id}</td></tr>`).join("")}</table>` + (h.length ? "" : `<span class="dim">no records yet</span>`); }
}
const PHASES = ["DRAIN", "FILTER", "RETURN", "SAMPLE"];
function renderSeq(f) {
  const ps = PLC_STATES.map((n, i) => `<div class="step ${f.plc.state === i ? "cur" : ""}"><span class="dot"></span><span>${i} ${n}</span></div>`).join("");
  const ss = Object.entries(C.STATES).map(([i, n]) => `<div class="step ${f.sens.state === +i ? "cur" : ""}"><span class="dot"></span><span>${i} ${n}</span></div>`).join("");
  const hold = Math.min(1, f.plc.holdoffEt / f.plc.tPurge), stab = Math.min(1, f.sens.stableT / C.control.latch.hold), seq = val(f, "SEQ_ACK");
  $("tab-seq").innerHTML = `<h3>${esc(SCENARIOS[S.id].title)}</h3><p class="dim" style="font-size:12px">${esc(SCENARIOS[S.id].desc)}</p>
    <h3>Machine</h3><table class="kv"><tr><td>Phase</td><td><b>${esc(f.phase)}</b> ${esc(f.job)}</td></tr><tr><td>Sample branch</td><td>${f.sampleK ? `<span class="chip info">K${f.sampleK} pickup + return, P-201 on</span>` : `<span class="chip off">closed</span>`}</td></tr>
      <tr><td>Main pump</td><td>${f.run.includes("P1") ? '<span class="chip ok">P-101 on</span>' : '<span class="chip off">off</span>'}</td></tr></table>
    <h3>Handshake</h3><table class="kv"><tr><td>SEQ</td><td class="mono">${f.plc.seq}</td></tr><tr><td>ACK (echo)</td><td class="mono">${seq} <span class="chip ${seq === f.plc.seq ? "ok" : "warn"}">${seq === f.plc.seq ? "ACK = SEQ" : "ACK != SEQ"}</span></td></tr><tr><td>KETTLE_ID</td><td class="mono">${f.plc.kettle}</td></tr>
      <tr><td>t_purge / t_pulse</td><td class="mono">${f.plc.tPurge} s / ${f.plc.tPulse} s</td></tr><tr><td>PURGE_HOLDOFF</td><td><div class="bar"><i style="width:${hold * 100}%"></i></div></td></tr><tr><td>stability timer</td><td><div class="bar"><i style="width:${stab * 100}%"></i></div></td></tr>
      <tr><td>latch</td><td>${fl(f, "LATCH_VALID") ? '<span class="chip ok">LATCH_VALID</span>' : '<span class="chip off">no valid latch</span>'} ${f.plc.stale ? '<span class="chip bad">stale latch rejected</span>' : ""}</td></tr></table>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><h3>PLC state</h3>${ps}</div><div><h3>Sensor STATE</h3>${ss}</div></div>`;
}
function renderChecks(f) {
  const g = S.geo, row = (ok, t, d = "") => `<div class="step"><span class="chip ${ok ? "ok" : "bad"}">${ok ? "OK" : "FAIL"}</span><span>${t} <span class="dim">${d}</span></span></div>`;
  const lv = fl(f, "LATCH_VALID"), sensorFlow = f.flow.includes("SNS"), main = f.flow.some((e) => ["drain", "return", "polish", "waste", "fresh", "filter"].includes(EDGES.find((x) => x.id === e).kind));
  $("tab-checks").innerHTML = `<h3>Geometry (design rules)</h3>
    ${row(g.dedicatedBranch, "Sensor on the dedicated sample branch", `neighbour pipes: ${g.sensorNeighbourKinds.join(", ")}`)}${row(!g.p2DischargeReachesPumpSuction && g.p2DischargeTanks.join() === "K1,K2,K3", "No pump-discharge-to-suction recirculation past the sensor", `P-201 discharge ends in ${g.p2DischargeTanks.join("/")}`)}${row(g.upwardVertical, "Vertical upward flow through the sensor", `spool ${g.axisLengthMm.toFixed(0)} mm, +Z`)}
    ${row(Object.values(DEAD_VOLUME_ML).every((v) => v <= V_DEAD_REGISTER_ML), "Dead volume covered", `register ${V_DEAD_REGISTER_ML} mL, worst path ${Math.max(...Object.values(DEAD_VOLUME_ML)).toFixed(0)} mL`)}
    <h3>Now (t = ${mmss(f.t)})</h3>
    ${row(!lv || (val(f, "STATE") === 4 && val(f, "SEQ_ACK") === f.hr[HR.findIndex((r) => r.name === "SEQ")]), "LATCH_VALID only with ACK = SEQ")}${row(!(sensorFlow && main), "Sample branch and main loop never flow together")}
    ${row(!sensorFlow || ["SAMPLE", "CIP", "AIR PURGE"].includes(f.phase), "Flow through the sensor only while sampling", sensorFlow ? "sensor flowing" : "no flow")}${row(!(f.plc.state === 4) || KETTLES[f.plc.kettle - 1].profile === 3, "Lockout only for the solid-fat profile", f.plc.state === 4 ? "LOCKED_OUT" : "")}
    ${row(f.plc.tPulse >= f.plc.tPurge + 15, "t_pulse >= t_purge + 15 s", `${f.plc.tPulse} s >= ${f.plc.tPurge} + 15`)}<p class="dim" style="margin-top:10px">The full suite (checks, perturbation runs and the sanitization gate) is <span class="mono">npm test</span> and <span class="mono">npm run test:perturb</span>.</p>`;
}
function renderPart() {
  const id = S.sel, p = PARTS[id]; if (!id || !p) return;
  const e = EDGES.find((x) => x.valve === id || x.id === id), rows = (p.rows ?? []).map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join("");
  $("tab-part").innerHTML = `<h3>${esc(p.title)}</h3><p>${esc(p.text)}</p>${rows ? `<table class="kv">${rows}</table>` : ""}${e && e.dn ? `<table class="kv"><tr><td>Line</td><td>${e.kind}, DN${e.dn}</td></tr></table>` : ""}`;
}
function renderUi(f) {
  const nm = f.phase === "idle" ? "IDLE" : f.phase; $("bannerLabel").textContent = nm; $("bannerLabel").className = "pill " + (["DISCARD"].includes(f.phase) || f.plc.state === 4 ? "alarm" : f.phase === "SAMPLE" || f.phase === "CIP" ? "smp" : "");
  $("bannerText").textContent = `${SCENARIOS[S.id].title}: ${f.job ? f.job + " - " : ""}${f.phase === "SAMPLE" ? `PLC ${PLC_STATES[f.plc.state]}, sensor ${STATE_NAME(f.sens.state)}` : f.plc.state === 4 ? `K${f.plc.kettle} cold-fat lockout, sample branch inhibited` : ""}`;
  $("time").textContent = `${mmss(f.t)} / ${mmss(S.run.meta.duration)}  (${utc(f.t)} UTC)`; $("stepName").textContent = f.phase === "idle" ? "" : `${f.phase} ${f.job}`;
  $("scrub").value = Math.round(1000 * f.t / S.run.meta.duration);
  const flags = FLAG_NAMES.filter(([n]) => fl(f, n)).map(([n]) => `<span class="chip ${["COLD_FAT_LOCKOUT", "TORN_FILTER", "TPM_OVER_LIMIT", "FOULING", "WATER_IN_OIL", "AERATION_TIMEOUT"].includes(n) ? "bad" : "ok"}">${n}</span>`).join("");
  $("hud").innerHTML = `<div class="row"><b>oil sensor</b><span class="chip info">${val(f, "STATE")} ${STATE_NAME(val(f, "STATE"))}</span></div><div class="row"><span class="dim">TPM live / latched</span><span>${val(f, "TPM").toFixed(2)} / ${val(f, "TPM_LATCHED").toFixed(2)} %</span></div>
    <div class="row"><span class="dim">oil T / bore fill</span><span>${val(f, "OIL_TEMP").toFixed(1)} C / ${val(f, "FILL_LEVEL").toFixed(0)} % full</span></div><div class="row"><span class="dim">turbidity / fouling</span><span>${val(f, "TURBIDITY").toFixed(0)} idx / ${val(f, "FOULING_INDEX").toFixed(1)} %</span></div>
    <div class="row"><span class="dim">SEQ / ACK</span><span>${f.plc.seq} / ${val(f, "SEQ_ACK")}</span></div><div>${flags || '<span class="dim">no flags</span>'}</div>`;
  if (S.pidApi) S.pidApi.update(f, `${val(f, "STATE")} ${STATE_NAME(val(f, "STATE"))}`);
  if (S.i !== lastIdx) { lastIdx = S.i; renderKettles(f); renderTrend(f); renderRegs(f); renderLog(f); renderSeq(f); if (S.tab === "checks") renderChecks(f); }
}

// ------------------------------------------------------------------------------------------------ ui wiring
function buildUi() {
  $("scnSel").innerHTML = SCENARIO_IDS.map((id) => `<option value="${id}">${esc(SCENARIOS[id].title)}</option>`).join("");
  $("scnSel").onchange = (e) => loadScenario(e.target.value);
  $("presets").innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button data-p="${k}">${p.label}</button>`).join(""); $("presets").onclick = (e) => { const b = e.target.closest("button"); if (b) preset(b.dataset.p); };
  $("tFlow").onclick = () => { S.flow = !S.flow; $("tFlow").classList.toggle("on", S.flow); applyFrame(S.t); };
  $("tPanels").onclick = () => setPanels(!S.hidePanels);
  $("tPid").onclick = () => $("pid").classList.toggle("hidden"); $("pidClose").onclick = () => $("pid").classList.add("hidden");
  S.pidApi = createPid($("pidBody"), { onPick: (id) => select(id) });
  $("play").onclick = () => { S.playing = !S.playing; $("play").textContent = S.playing ? "Pause" : "Play"; };
  $("speed").onchange = (e) => { S.speed = +e.target.value; }; $("scrub").oninput = (e) => { applyFrame(+e.target.value / 1000 * S.run.meta.duration); };
  addEventListener("keydown", (e) => { if (e.code === "Space" && e.target.tagName !== "SELECT") { e.preventDefault(); $("play").click(); } });
  $("tabs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.tab = b.dataset.tab; for (const x of $("tabs").children) x.classList.toggle("on", x === b); for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t.id === `tab-${S.tab}`); lastIdx = -1; applyFrame(S.t); };
  $("tab-about").innerHTML = ABOUT; S.geo = geometricInvariants();
  $("lEv").onclick = () => { S.log = "ev"; $("lEv").classList.add("on"); $("lHa").classList.remove("on"); lastIdx = -1; applyFrame(S.t); }; $("lHa").onclick = () => { S.log = "ha"; $("lHa").classList.add("on"); $("lEv").classList.remove("on"); lastIdx = -1; applyFrame(S.t); };
  $("hmiK").onclick = (e) => { const c = e.target.closest("[data-k]"); if (c) select(`K${c.dataset.k}`); };
  let down = null; canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; const r = canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const h = ray.intersectObjects(S.pick, false).find((x) => x.object.userData.inst); if (h) select(h.object.userData.inst); });
}
function select(id) { S.sel = id; if (PARTS[id]) { renderPart(); S.tab = "part"; for (const x of $("tabs").children) x.classList.toggle("on", x.dataset.tab === "part"); for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t.id === "tab-part"); } lastIdx = -1; applyFrame(S.t); }
async function loadScenario(id) {
  S.id = id; $("scnSel").value = id; const r = simulate(id); S.run = r; S.frames = r.frames; S.t = 0; lastIdx = -1; applyFrame(0); history.replaceState(null, "", `?scn=${id}`); return r;
}
let last = performance.now();
function loop(now) { const dt = (now - last) / 1000; last = now; if (S.playing && S.run) { S.t += dt * S.speed; if (S.t >= S.run.meta.duration) { S.t = S.run.meta.duration; S.playing = false; $("play").textContent = "Play"; } applyFrame(S.t); }
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); }
init().then(() => requestAnimationFrame(loop)).catch((e) => { S.errors.push(String(e.stack ?? e)); $("loading").textContent = "Load failed: " + e.message; console.error(e); });
window.__twin = { S, applyFrame, loadScenario, preset, camera, controls, renderer, scene, world, dyn, select, setPanels, THREE };
