// Sanitization gate: the public repo must not contain internal names, design numbers or personal paths. Usage: node tests/sanitize.mjs [--mutant]
// --mutant injects a forbidden term into the scanned set; the gate must then exit 1 (npm run test:perturb checks that).
// The terms are assembled from parts so this file does not contain them itself.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const J = (...p) => p.join("");
const TERMS = [J("Du", "gef"), J("PT", "X"), J("Prima", "tronic"), J("sensor_master", "_contract"), J("du", "gef_probe"), J("Mod", "bus"), J("IS", "DU"), J("IO", "-Link"), J("\\w\\.(ste", "p|stp)\\b"), J("N", "DA\\b"), J("/Us", "ers/"), J("pico", "farad"),
  J("master_", "contract"), J("EU", "R\\b"), J("€"), J("\\bpri", "ce"), J("\\bpri", "cing"), J("\\bco", "st\\b"), J("\\bquo", "te\\b"), J("\\binvo", "ice")];
const BIN = [J("Du", "gef"), J("PT", "X-310"), J("Prima", "tronic"), J("sensor_master", "_contract"), J("du", "gef_probe")];
const PATTERNS = [...TERMS.map((t) => new RegExp(t, "i")), /\b\d+(\.\d+)?\s?pF\b/, /\b(3000[1-9]|3001\d|3002[01]|4000[1-9]|4001[0-4])\b/, /\b0x3[01][0-9a-f]{2}\b/i];
const INTERNAL_GLB = /electrode|feedthrough|window|o[-_]?ring|seal|pcb|\bpad\b|light[-_ ]?pipe|belleville|thermowell|al2o3|sapphire|quartz|ffkm|\brod\b|insert|lstem|guard|optic|ceramic|gasket|standoff|spacer/i;
export function scanText(name, text) { const hits = []; text.split("\n").forEach((l, i) => { for (const p of PATTERNS) if (p.test(l)) hits.push(`${name}:${i + 1}: ${p.source}`); }); return hits; }
export function glbNodeNames(buf) { const len = buf.readUInt32LE(12); const json = JSON.parse(buf.slice(20, 20 + len).toString("utf8")); return [...(json.nodes ?? []).map((n) => n.name), ...(json.meshes ?? []).map((m) => m.name), ...(json.materials ?? []).map((m) => m.name)].filter(Boolean); }

const root = new URL("..", import.meta.url).pathname, SKIP = new Set(["node_modules", ".git", "shots"]);
const TEXT = new Set([".js", ".mjs", ".json", ".md", ".html", ".css", ".yml", ".yaml", ".txt", ".py", ".svg", ".command", ".in", ".lock", ""]);
function* walk(dir) { for (const f of readdirSync(dir)) { if (SKIP.has(f)) continue; const p = join(dir, f), st = statSync(p); if (st.isDirectory()) { if (p.endsWith("vendor/three")) continue; yield* walk(p); } else yield p; } }

const mutant = process.argv.includes("--mutant");
let hits = [], n = 0;
for (const p of walk(root)) {
  const rel = relative(root, p), ext = extname(p).toLowerCase(); n++;
  if (rel === "package-lock.json" || rel === "tests/sanitize.mjs") continue;      // this file holds the term machinery
  if (TEXT.has(ext)) hits.push(...scanText(rel, readFileSync(p, "utf8")));
  else if (ext === ".glb") {
    const b = readFileSync(p), s = b.toString("latin1");
    for (const t of BIN) if (new RegExp(t, "i").test(s)) hits.push(`${rel}: binary contains ${t}`);
    if (rel.startsWith("assets/sensor/")) for (const name of glbNodeNames(b)) if (INTERNAL_GLB.test(name)) hits.push(`${rel}: internal part name in the node list: ${name}`);
  }
}
// self-test of the scanner: every term must be caught, a clean line must pass
const samples = [J("The ", "Du", "gef", " machine"), J("model ", "PT", "X", "-310"), "see " + J("sensor_master", "_contract", ".json"), J("file x.", "ste", "p"), "C = 4.12 pF", "register 30009", J("Mod", "bus", " RTU"), J("price", " list"), "/" + J("Us", "ers/") + "someone"];
const missed = samples.filter((t) => !scanText("sample", t).length);
if (missed.length) { console.log(`FAIL scanner misses: ${missed.join(" | ")}`); hits.push("scanner self-test"); } else console.log(`ok   scanner self-test: ${samples.length} forbidden samples caught`);
if (scanText("clean", "Frying-oil filtration unit with an inline oil-quality sensor, TPM 24 %").length) { console.log("FAIL scanner flags a clean line"); hits.push("false positive"); }
if (mutant) { hits.push(...scanText("mutant", `// ${J("Du", "gef")} mutant`)); const glbMut = INTERNAL_GLB.test("electrode_rod") ? ["mutant: internal part name in the node list: electrode_rod"] : []; hits.push(...glbMut); }
console.log(`${hits.length ? "FAIL" : "ok  "} sanitization gate: ${n} files scanned, ${hits.length} forbidden hit(s)`);
for (const h of hits.slice(0, 40)) console.log("  ", h);
process.exit(hits.length ? 1 : 0);
