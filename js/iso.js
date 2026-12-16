// Live P&ID (ISO 10628 style symbols) generated from the layout graph: every pipe is an edge of EDGES, so the diagram and the
// 3D machine cannot disagree. Lines glow when the solved flow carries oil (amber), the sample branch (cyan) or air (white).
import { EDGES, VALVES, KETTLES } from "./layout.js";

const NS = "http://www.w3.org/2000/svg", XK = [200, 440, 680];
const px = (k, off) => XK[k - 1] + off, OFF = { D: -60, R: -20, SP: 20, SR: 60 };
// 2D polylines per edge id (x right, y down). Headers: return y 190, drain y 250, sample return y 300, sample pickup y 340.
const P = {};
for (const k of [1, 2, 3]) {
  P[`D${k}`] = [[px(k, OFF.D), 120], [px(k, OFF.D), 250]];
  P[`R${k}`] = [[px(k, OFF.R), 190], [px(k, OFF.R), 120]];
  P[`SP${k}`] = [[px(k, OFF.SP), 120], [px(k, OFF.SP), 340]];
  P[`SR${k}`] = [[px(k, OFF.SR), 300], [px(k, OFF.SR), 120]];
}
const HSPT = 660, PX = px(2, OFF.SR);          // pickup tee x, sensor column x (= return tee of kettle 2)
Object.assign(P, {
  HD12: [[px(1, OFF.D), 250], [px(2, OFF.D), 250]], HD23: [[px(2, OFF.D), 250], [px(3, OFF.D), 250]], HD3S: [[px(3, OFF.D), 250], [930, 250]],
  SUC: [[1030, 265], [1092, 265]], P1: [[1092, 265], [1110, 265], [1110, 247]], DIS: [[1110, 247], [1110, 215]],
  JD_F: [[1110, 215], [1230, 215], [1230, 240]], F1: [[1230, 240], [1230, 300]], F_JR: [[1230, 300], [1300, 300], [1300, 190]],
  JR_HR3: [[1300, 190], [px(3, OFF.R), 190]], HR32: [[px(3, OFF.R), 190], [px(2, OFF.R), 190]], HR21: [[px(2, OFF.R), 190], [px(1, OFF.R), 190]],
  POL: [[1300, 190], [1300, 150], [960, 150], [960, 215]], WST: [[1110, 215], [1110, 110]], FRS: [[980, 400], [980, 295]],
  HSP12: [[px(1, OFF.SP), 340], [px(2, OFF.SP), 340]], HSP2T: [[px(2, OFF.SP), 340], [HSPT, 340]], HSP3T: [[px(3, OFF.SP), 340], [HSPT, 340]],
  HSPT_P2: [[HSPT, 340], [HSPT, 640], [PX + 18, 640]], P2: [[PX + 18, 640], [PX, 640], [PX, 622]], P2_JS: [[PX, 622], [PX, 510]],
  AIR_JS: [[PX - 80, 510], [PX, 510]], JS_SNS: [[PX, 510], [PX, 488]], SNS: [[PX, 488], [PX, 412]], SNS_HSRT: [[PX, 412], [PX, 300]],
  HSR21: [[PX, 300], [px(1, OFF.SR), 300]], HSR23: [[PX, 300], [px(3, OFF.SR), 300]],
});
// symbol positions: [x, y, orientation, label side]
const VSYM = {}; for (const k of [1, 2, 3]) { VSYM[`D${k}`] = [px(k, OFF.D), 165, "v", "l"]; VSYM[`R${k}`] = [px(k, OFF.R), 152, "v", "t"]; VSYM[`SP${k}`] = [px(k, OFF.SP), 219, "v", "l"]; VSYM[`SR${k}`] = [px(k, OFF.SR), 270, "v", "r"]; }
Object.assign(VSYM, { VPOL: [1130, 150, "h"], VW: [1110, 135, "v", "r"], VF: [980, 340, "v", "r"], VAIR: [PX - 40, 510, "h"] });
const SOL = new Set(["SP1", "SP2", "SP3", "SR1", "SR2", "SR3", "VPOL", "VW", "VF", "VAIR"]);
const T = (x, y, s, c = "t", a = "middle") => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}">${s}</text>`;
const KIND_COL = { drain: "main", filter: "main", return: "main", polish: "main", waste: "main", fresh: "main", pump: "main", sample_pick: "smp", sample: "smp", sample_return: "smp", sensor: "smp", air: "air" };

function valve(v) {
  const [x, y, o] = VSYM[v.id], sol = SOL.has(v.id), rot = o === "v" ? 90 : 0;
  const body = `<g transform="translate(${x},${y}) rotate(${rot})"><path d="M-9,-7 L9,7 L9,-7 L-9,7 Z" class="vbody"/>${sol ? `<path d="M0,0 V-11" class="sym"/><rect x="-5" y="-17" width="10" height="6" class="coil"/>` : `<path d="M0,0 V-10" class="sym"/><path d="M-5,-10 H5" class="sym"/>`}</g>`;
  const lab = o === "v" ? (VSYM[v.id][3] === "l" ? T(x - 14, y + 4, v.tag, "tag", "end") : VSYM[v.id][3] === "t" ? T(x, y - 14, v.tag, "tag") : T(x + 14, y + 4, v.tag, "tag", "start")) : T(x, y + 24, v.tag, "tag");
  return `<g class="valve pick" data-v="${v.id}" data-inst="${v.id}"><title>${v.title}</title>${body}${lab}</g>`;
}
const pump = (id, tag, x, y) => `<g class="pick" data-inst="${id}" data-pump="${id}"><circle cx="${x}" cy="${y}" r="18" class="pump"/><path d="M${x - 8},${y + 9} L${x},${y - 11} L${x + 8},${y + 9}" class="sym" transform="rotate(90 ${x} ${y})"/>${T(x, y + 34, tag, "tag")}</g>`;
const tank = (x, y, w, h, tag, sub) => `<g class="pick" data-inst="${tag}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" class="tank"/>${T(x + w / 2, y + 16, tag, "tag")}${T(x + w / 2, y + 30, sub, "dim")}</g>`;
const inst = (x, y, tag, sub = "") => `<g data-inst="${tag}"><circle cx="${x}" cy="${y}" r="13" class="inst"/><path d="M${x - 13},${y} H${x + 13}" class="sym"/>${T(x, y - 3, tag.split("-")[0], "itag")}${T(x, y + 10, tag.split("-")[1] ?? "", "itag")}${sub ? T(x + 18, y + 4, sub, "dim", "start") : ""}</g>`;

export function pidSvg() {
  const lines = EDGES.filter((e) => P[e.id]).map((e) => `<polyline points="${P[e.id].map((p) => p.join(",")).join(" ")}" class="pipe ${KIND_COL[e.kind]} ${e.kind === "sensor" ? "sensorpipe" : ""}" data-e="${e.id}" data-dn="${e.dn}"/>`).join("");
  const kettles = KETTLES.map((k, i) => { const x = XK[i];
    return `<g class="pick" data-inst="K${k.id}"><rect x="${x - 70}" y="38" width="140" height="82" rx="6" class="tank"/>${T(x, 58, `K${k.id}  fryer kettle`, "tag")}${T(x, 73, ["SUNFLOWER", "RAPESEED", "TALLOW"][i] + " (id " + k.profile + ")", "dim")}<text x="${x}" y="105" class="kval" data-kt="${k.id}" text-anchor="middle"></text></g>${inst(x + 82, 80, `TT-30${k.id}`)}`; }).join("");
  const fu = `<rect x="905" y="30" width="560" height="450" rx="10" class="zone"/>${T(920, 48, "FILTRATION UNIT FU (central, on castors)", "zonet", "start")}`
    + `<rect x="${PX - 170}" y="378" width="360" height="300" rx="10" class="zone smpzone"/>${T(PX - 160, 396, "SAMPLE SKID", "zonet", "start")}${T(PX - 160, 410, "dedicated branch", "dim", "start")}`;
  const parts = [
    tank(930, 215, 100, 80, "T-101", "sump"), tank(930, 400, 100, 56, "T-102", "fresh oil"), tank(1060, 55, 100, 50, "T-103", "waste drum"),
    pump("P1", "P-101", 1110, 265), pump("P2", "P-201", PX, 640),
    `<g class="pick" data-inst="F1"><rect x="1205" y="240" width="50" height="60" class="filt"/><path d="M1205,300 L1255,240" class="sym"/>${T(1230, 318, "F-101", "tag")}${T(1230, 331, "pad / cartridge", "dim")}</g>`,
    `<g data-inst="ST1"><path d="M1055,258 L1065,272 M1065,258 L1055,272" class="sym"/>${T(1060, 288, "ST-101", "tag")}</g>`,
    `<g data-inst="CV1"><path d="M1102,236 L1118,236 L1110,226 Z" class="sym"/>${T(1130, 238, "CV-101", "tag", "start")}</g>`,
    `<g class="pick" data-inst="FI201"><circle cx="${PX}" cy="565" r="12" class="inst"/>${T(PX, 569, "FI", "itag")}${T(PX + 20, 569, "FI-201", "tag", "start")}</g>`,
    // the sensor
    `<g class="pick sens" data-inst="SNS"><rect x="${PX - 25}" y="412" width="50" height="76" rx="4" class="sns"/><path d="M${PX},480 V430 M${PX - 8},440 L${PX},428 L${PX + 8},440" class="arrow"/>${T(PX - 34, 436, "AIT-201", "tag", "end")}${T(PX - 34, 450, "oil sensor", "tag", "end")}<text x="${PX - 34}" y="464" class="dim" text-anchor="end" id="pidSt"></text><text x="${PX - 34}" y="477" class="dim" text-anchor="end">flow +Z (up)</text></g>`,
    inst(1005, 200, "LT-101"), inst(1180, 275, "PDT-101"), inst(1075, 330, "TT-101"),
    `<g data-inst="AIR"><rect x="${PX - 124}" y="498" width="44" height="24" class="tank"/>${T(PX - 102, 514, "AIR", "tag")}${T(PX - 102, 534, "6 bar", "dim")}</g>`,
  ].join("");
  const valves = VALVES.map(valve).join("");
  const labels = T(20, 192, "return HR", "dim", "start") + T(20, 252, "drain HD", "dim", "start") + T(20, 302, "smp. return", "dim", "start") + T(20, 342, "smp. pickup", "dim", "start")
    + T(760, 186, "return header, from F-101", "dim", "start") + T(PX - 160, 700, "sample pump P-201 takes oil from kettle k and returns it to the same kettle k", "dim", "start");
  return `<svg xmlns="${NS}" viewBox="0 0 1480 720" class="pid" role="img" aria-label="P&amp;ID of the concept machine">
<defs><marker id="ar" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#b3a89f"/></marker></defs>
<rect width="1480" height="720" class="bg"/>${fu}<g class="lines">${lines}</g>${kettles}${parts}${valves}${labels}
<g class="legend" transform="translate(1180,520)"><line x1="0" y1="10" x2="30" y2="10" class="pipe main flow"/>${T(38, 14, "oil, main loop (flowing)", "dim", "start")}<line x1="0" y1="30" x2="30" y2="30" class="pipe smp flow"/>${T(38, 34, "sample branch (flowing)", "dim", "start")}<line x1="0" y1="50" x2="30" y2="50" class="pipe air flow"/>${T(38, 54, "air purge", "dim", "start")}<line x1="0" y1="70" x2="30" y2="70" class="pipe main"/>${T(38, 74, "no flow", "dim", "start")}<path d="M0,90 l10,7 v-14 z M10,90 l-10,7" class="vbody on"/>${T(38, 98, "valve open", "dim", "start")}<path d="M0,110 l10,7 v-14 z" class="vbody"/>${T(38, 118, "valve closed", "dim", "start")}</g></svg>`;
}

export function createPid(container, { onPick } = {}) {
  container.innerHTML = pidSvg();
  const svg = container.querySelector("svg"), pipes = [...svg.querySelectorAll("[data-e]")], valves = [...svg.querySelectorAll("[data-v]")], pumps = [...svg.querySelectorAll("[data-pump]")];
  const kv = [...svg.querySelectorAll("[data-kt]")], st = svg.querySelector("#pidSt");
  svg.addEventListener("click", (e) => { const g = e.target.closest("[data-inst]"); if (g && onPick) onPick(g.dataset.inst); });
  return { svg, update(f, stateName) {
    const fl = new Set(f.flow), op = new Set(f.open), rn = new Set(f.run);
    for (const p of pipes) p.classList.toggle("flow", fl.has(p.dataset.e));
    for (const v of valves) v.classList.toggle("open", op.has(v.dataset.v));
    for (const p of pumps) p.classList.toggle("on", rn.has(p.dataset.pump));
    kv.forEach((t, i) => { const k = f.k[i]; t.textContent = `${k.T.toFixed(0)} C  ${k.L.toFixed(0)} L`; });
    if (st) st.textContent = stateName;
  } };
}
