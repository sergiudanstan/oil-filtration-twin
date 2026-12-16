// Runs the suite once per perturbation; each must exit 1 (the checks can fail). Usage: node tests/perturb_all.mjs
import { spawnSync } from "node:child_process";
let bad = 0;
for (const p of ["purge", "ack", "lockout", "flow", "pulse", "regmap", "water", "flags"]) {
  const r = spawnSync(process.execPath, ["tests/run.mjs", `--perturb=${p}`], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname });
  const fails = (r.stdout.match(/^FAIL .*/gm) ?? []);
  const caught = r.status === 1 && fails.length > 0;
  console.log(`${caught ? "ok  " : "MISSED"} perturb=${p}: exit ${r.status}, ${fails.length} failing check(s)${fails[0] ? ` e.g. ${fails[0].slice(5, 110)}` : ""}`);
  if (!caught) bad++;
}
{ const r = spawnSync(process.execPath, ["tests/sanitize.mjs", "--mutant"], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname }), caught = r.status === 1 && /mutant/.test(r.stdout);
  console.log(`${caught ? "ok  " : "MISSED"} sanitization mutant: exit ${r.status}`); if (!caught) bad++; }
console.log(bad ? `${bad} perturbation(s) NOT caught` : "all perturbations caught");
process.exit(bad ? 1 : 0);
