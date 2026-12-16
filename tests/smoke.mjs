// Headless smoke test: serve the folder on a free port, load the page in Chrome, fail on any console error, failed request or page error,
// run and scrub every scenario, open the P&ID, every camera preset, both register views and both logs; screenshots into shots/.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { startServer } from "../tools/serve.mjs";
const s = await startServer(0), shots = new URL("../shots/", import.meta.url).pathname; mkdirSync(shots, { recursive: true });
const b = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1680, height: 1000 } });
const problems = [];
p.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
p.on("console", (m) => { if (m.type() === "error") problems.push(`console.error: ${m.text()}`); });
p.on("response", (r) => { if (r.status() >= 400) problems.push(`http ${r.status()}: ${r.url()}`); });
p.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
await p.goto(`${s.url}/index.html`);
try { await p.waitForFunction(() => window.__twin?.S.ready, null, { timeout: 120000 }); } catch { problems.push("page not ready: " + await p.evaluate(() => document.getElementById("loading")?.textContent)); }
let out = [];
if (!problems.length) out = await p.evaluate(async () => {
  const d = window.__twin, res = [];
  for (const id of ["normal", "torn", "boilout", "tallow", "fouling", "skip"]) { await d.loadScenario(id); const n = d.S.run.meta.duration; for (let t = 0; t <= n; t += 7) d.applyFrame(t); d.applyFrame(n);
    res.push(`${id} ${n} s, ${d.S.run.haccp.length} HACCP, ${d.S.run.events.length} events`); }
  for (const k of ["overview", "kettles", "fu", "sensor", "skid", "rear", "top"]) d.preset(k);
  document.getElementById("tPid").click(); d.applyFrame(100); document.getElementById("pidClose").click();
  document.getElementById("lHa").click(); for (const t of ["part", "checks", "about", "seq"]) document.querySelector(`[data-tab=${t}]`).click();
  return res.concat([`errors: ${JSON.stringify(d.S.errors)}`]);
});
const check = await p.evaluate(() => { const c = document.querySelector("canvas"), d = window.__twin; return { w: c?.width, h: c?.height, kits: d ? Object.keys(d.dyn.pipes).length : 0 }; });
if (p && !problems.length) {
  await p.evaluate(async () => { const d = window.__twin; await d.loadScenario("normal"); d.setPanels(false); d.preset("overview"); d.applyFrame(535); document.getElementById("lEv").click(); });
  await p.waitForTimeout(500); await p.screenshot({ path: shots + "smoke_overview_discard.png" });
  await p.evaluate(() => { const d = window.__twin; d.preset("sensor"); d.applyFrame(250); }); await p.waitForTimeout(400); await p.screenshot({ path: shots + "smoke_sensor.png" });
  await p.evaluate(() => { document.getElementById("tPid").click(); }); await p.waitForTimeout(300); await p.screenshot({ path: shots + "smoke_pid.png" });
}
await b.close(); s.server.close();
if (out.some((l) => l.startsWith("errors: ") && l !== "errors: []")) problems.push(out.find((l) => l.startsWith("errors: ")));
if (!check.w || !check.h) problems.push("no rendered canvas");
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`ok: canvas ${check.w}x${check.h}, ${check.kits} pipe edges\n${out.join("\n")}\nno console errors, no failed requests`);
