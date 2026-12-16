// Screenshots of the page: node tools/shots.mjs <outdir> [spec...]  spec = name:scenario:preset:time[:pid|panels]
import { chromium } from "playwright-core";
import { startServer } from "./serve.mjs";
import { mkdirSync } from "node:fs";
const [out, ...specs] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const s = await startServer(0);
const b = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1680, height: 1000 } });
const problems = []; p.on("pageerror", (e) => problems.push("pageerror " + e.message)); p.on("console", (m) => { if (m.type() === "error") problems.push("console " + m.text()); });
await p.goto(`${s.url}/index.html`); await p.waitForFunction(() => window.__twin?.S.ready, null, { timeout: 120000 });
for (const spec of specs) {
  const [name, scn, pre, t, opt] = spec.split(":");
  await p.evaluate(async ([scn, pre, t, opt]) => { const d = window.__twin; if (d.S.id !== scn) await d.loadScenario(scn); d.setPanels(opt === "panels"); document.getElementById("pid").classList.toggle("hidden", opt !== "pid"); d.preset(pre); d.applyFrame(+t); }, [scn, pre, t, opt]);
  await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${name}.png` }); console.log(`${out}/${name}.png`);
}
console.log("problems:", problems.length ? problems.join("\n") : "none", "| twin errors:", JSON.stringify(await p.evaluate(() => window.__twin.S.errors)));
await b.close(); s.server.close();
