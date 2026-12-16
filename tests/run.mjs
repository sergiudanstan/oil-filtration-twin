// Deterministic checks of the machine twin. Usage: node tests/run.mjs [--perturb[=name]]
// --perturb breaks one rule on purpose (default `purge`; also ack, lockout, flow, pulse, regmap, water, flags); the suite must then exit 1.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { SPEC as C } from "../js/spec.js";
import { simulate } from "../js/sim.js";
import { SCENARIO_IDS } from "../js/scenarios.js";
import { OilSensor } from "../js/sensor.js";
import { KETTLES, geometricInvariants, DEAD_VOLUME_ML, V_DEAD_REGISTER_ML, edgeById, SNS, EDGES } from "../js/layout.js";
import { tPurge, tPulse, PROFILES, TORN_NTU_THRESHOLD } from "../js/model.js";

const arg = process.argv.find((a) => a.startsWith("--perturb")), perturb = arg ? (arg.split("=")[1] || "purge") : null;
let fails = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { fails++; console.log("FAIL", msg); } else console.log("ok  ", msg); };
const IR = Object.fromEntries(C.IR.map((r) => [r.name, r])), HR = Object.fromEntries(C.HR.map((r) => [r.name, r]));
const val = (f, name) => { const r = IR[name]; const raw = f.ir[r.offset]; return (r.type === "int16" && raw > 32767 ? raw - 65536 : raw) * r.scale; };   // decoded with the CONTRACT's offsets
const hval = (f, name) => f.hr[HR[name].offset] * HR[name].scale;
const flag = (f, name) => ((f.ir[IR.STATUS_FLAGS.offset] >> C.FLAGS[name]) & 1) === 1;
const SAMPLE_PHASES = new Set(["SAMPLE", "CIP", "AIR PURGE"]);

const runs = Object.fromEntries(SCENARIO_IDS.map((id) => [id, simulate(id, { perturb })]));
if (perturb) console.log(`(perturbed: ${perturb})`);

// ---- 1. register map of the sensor model equals the generic spec
{
  const L = runs.normal.meta.layout;
  const same = (mine, theirs) => mine.length === theirs.length && theirs.every((r) => { const m = mine.find((x) => x.name === r.name); return m && m.offset === r.offset && m.scale === r.scale && m.type === r.type; });
  const contiguous = (a) => a.map((r) => r.offset).sort((x, y) => x - y).every((o, i) => o === i);
  ok(C.IR.length === 20 && C.HR.length === 12, "register map: 20 sensor outputs + 12 settings in the spec");
  ok(same(L.ir, C.IR) && contiguous(L.ir), "register map: outputs of the sensor model = spec (name, offset, scale, type), offsets contiguous");
  ok(same(L.hr, C.HR) && contiguous(L.hr), "register map: settings of the sensor model = spec (name, offset, scale, type), offsets contiguous");
  ok(new Set(Object.values(C.FLAGS)).size === Object.keys(C.FLAGS).length && Object.keys(C.FLAGS).length === 13, "status flags: 13 distinct bits");
  ok(C.haccpFields.length === 6 && C.haccpFields.every((f) => /^[a-z_]+$/.test(f)), "HACCP record: 6 fields, no personal data");
}

// ---- 2. handshake: no latch without ACK == SEQ
for (const [id, r] of Object.entries(runs)) {
  const bad = r.frames.find((f) => flag(f, "LATCH_VALID") && !(val(f, "STATE") === 4 && val(f, "SEQ_ACK") === hval(f, "SEQ")));
  ok(!bad, `${id}: LATCH_VALID only with STATE 4 and ACK == SEQ${bad ? ` (t = ${bad.t})` : ""}`);
  const stale = r.meta.results.filter((x) => x.valid && x.ack !== x.seq);
  ok(stale.length === 0, `${id}: every accepted result has ACK == SEQ (${r.meta.results.filter((x) => x.valid).length} accepted)${stale.length ? `, stale accepted at t = ${stale[0].t}` : ""}`);
  const hbad = r.haccp.find((h) => !r.meta.results.find((x) => x.t === h.t && x.ack === x.seq && x.kettle === h.kettle_id));
  ok(!hbad, `${id}: every HACCP record comes from an acknowledged result, fields ${Object.keys(r.haccp[0] ?? {}).filter((k) => k !== "t" && k !== "utc").join(",") === C.haccpFields.filter((k) => k !== "utc_timestamp").join(",")}`);
}

// ---- 2b. sample-derived flags only from SAMPLING / STABLE_LATCHED (nothing during PURGE_HOLDOFF)
for (const [id, r] of Object.entries(runs)) {
  const bad = r.frames.find((f) => ![3, 4].includes(val(f, "STATE")) && (flag(f, "TPM_OVER_LIMIT") || flag(f, "TORN_FILTER") || flag(f, "WATER_IN_OIL")));
  const purge = r.frames.filter((f) => val(f, "STATE") === 2).length;
  ok(!bad && purge > 0, `${id}: TPM_OVER_LIMIT / TORN_FILTER / WATER_IN_OIL only in STATE 3 or 4, never during PURGE_HOLDOFF (${purge} purge ticks checked)${bad ? `, raised in STATE ${val(bad, "STATE")} at t = ${bad.t}` : ""}`);
}

// ---- 3. timing laws and purge hold-off
for (const [id, r] of Object.entries(runs)) {
  const { vDead, qLpm } = r.meta;
  const wrong = r.meta.pulses.filter((p) => p.purgeS !== tPurge(vDead, qLpm) || p.pulseS !== tPulse(tPurge(vDead, qLpm)) || p.pulseS < p.purgeS + C.control.pulseMargin);
  ok(r.meta.pulses.length > 0 && !wrong.length, `${id}: PLC t_purge = max(3 V/Q, ${C.control.purgeFloor}) = ${r.meta.pulses[0]?.purgeS} s, t_pulse = max(t_purge + ${C.control.pulseMargin}, ${C.control.pulseFloor}) = ${r.meta.pulses[0]?.pulseS} s, t_pulse >= t_purge + 15`);
  const sbad = r.meta.pulses.filter((p) => p.sensorPulse < p.sensorPurge + C.control.pulseMargin || p.sensorPurge < C.control.purgeFloor);
  ok(!sbad.length, `${id}: sensor registers PULSE_ACTIVE_S >= t_purge + 15 and t_purge >= ${C.control.purgeFloor} s (${r.meta.pulses.map((p) => `${p.sensorPurge}/${p.sensorPulse}`).filter((v, i, a) => a.indexOf(v) === i).join(", ")})`);
  let early = null;
  for (const p of r.meta.pulses) { const f = r.frames.find((f) => f.t >= p.t && flag(f, "LATCH_VALID") && val(f, "SEQ_ACK") === p.seq);
    if (f && f.t - p.t < p.sensorPurge) early = early ?? { p, f }; }
  ok(!early, `${id}: no latch before t_purge has elapsed since the valve switch${early ? ` (SEQ ${early.p.seq} latched ${early.f.t - early.p.t} s after the switch)` : ""}`);
}

// ---- 4. cold-fat lockout only for the solid-fat profile
{
  let badSensor = null, badPlc = null;
  for (const [id, r] of Object.entries(runs)) for (const f of r.frames) {
    if (flag(f, "COLD_FAT_LOCKOUT") && hval(f, "OIL_PROFILE") !== 3) badSensor = badSensor ?? `${id} t=${f.t}`;
    if (f.plc.state === 4 && KETTLES[f.plc.kettle - 1].profile !== 3) badPlc = badPlc ?? `${id} t=${f.t}`;
  }
  ok(!badSensor && !badPlc, `lockout (sensor bit 1 and PLC LOCKED_OUT) only for OIL_PROFILE 3, never for sunflower/rapeseed${badSensor || badPlc ? ` (${badSensor || badPlc})` : ""}`);
  const t = runs.tallow, locked = t.frames.filter((f) => f.plc.state === 4);
  ok(locked.length > 100 && locked.every((f) => f.plc.kettle === 3), `tallow: K3 is locked out for ${locked.length} s while K1 is sampled normally`);
  const rel = t.frames.find((f) => f.t > (locked[0]?.t ?? 0) && f.plc.state !== 4);
  ok(rel && rel.k[2].T >= C.control.lockout.tC - 0.1 && locked.every((f) => f.k[2].T < C.control.lockout.tC), `tallow: released only when the kettle reaches ${C.control.lockout.tC} C (${rel?.k[2].T.toFixed(1)} C at t = ${rel?.t})`);
  ok(locked.every((f) => f.sampleK === 0 && !f.plc.enable), "tallow: while locked out only the sample branch is inhibited (valves closed, pump P2 off)");
  ok(t.meta.results.some((x) => x.kettle === 1 && x.valid) && t.meta.results.some((x) => x.kettle === 3 && x.valid), "tallow: K1 result valid during the cold start, K3 result valid after the release");
  ok(t.frames.some((f) => flag(f, "READY_FOR_HOT_PRIMING")), "tallow: READY_FOR_HOT_PRIMING reported for the empty cold pipe");
}

// ---- 5. discard at the limit
{
  const lim = (r, f) => hval(f, "TPM_LIMIT");
  for (const [id, r] of Object.entries(runs)) {
    const lm = hval(r.frames[r.frames.length - 1], "TPM_LIMIT");
    const wrong = r.meta.results.filter((x) => x.valid && x.discard !== (x.tpm >= lm && !x.water && !x.cip));
    ok(Math.abs(lm - C.control.limitDefault) < 1e-9 && !wrong.length, `${id}: discard request iff valid latch >= ${lm.toFixed(1)} % and no WATER_IN_OIL / CIP (${r.meta.results.filter((x) => x.discard).length} discards)${wrong.length ? `, wrong at t = ${wrong[0].t}` : ""}`);
  }
  const d = runs.normal.meta.results.find((x) => x.discard);
  ok(d && d.tpm >= 24 && d.truth > 24 - C.accuracyTpm, `normal: K1 discard at ${d?.tpm.toFixed(2)} % (truth ${d?.truth.toFixed(2)} %), limit 24.0 %`);
  const after = runs.normal.meta.results.find((x) => x.kettle === 1 && x.t > (d?.t ?? 1e9));
  ok(after && after.tpm < 6 && !after.discard, `normal: after discard + refill the new sample shows fresh oil (${after?.tpm.toFixed(2)} %)`);
  const w = runs.boilout.meta.results.find((x) => x.water);
  ok(w && w.tpm >= 24 && !w.discard, `boilout: water-biased reading ${w?.tpm.toFixed(1)} % >= limit but WATER_IN_OIL blocks the discard`);
  ok(runs.normal.meta.results.every((x) => !x.water) && runs.boilout.meta.results.filter((x) => !x.water).every((x) => x.truth < 24 || x.discard), "WATER_IN_OIL only in the boil-out run; no missed discard on a valid reading");
}

// ---- 6. flow through the sensor only in sample / CIP / air purge; dedicated, same-kettle sample paths
{
  let bad = null, bad2 = null, bad3 = null;
  for (const [id, r] of Object.entries(runs)) for (const f of r.frames) {
    const sensorFlow = f.flow.includes("SNS"), sampleEdges = f.flow.some((e) => edgeById[e].kind === "sample" || edgeById[e].kind === "sample_return" || edgeById[e].kind === "sensor");
    if ((sensorFlow || sampleEdges) && !SAMPLE_PHASES.has(f.phase)) bad = bad ?? `${id} t=${f.t} phase ${f.phase}`;
    const mainFlow = f.flow.some((e) => ["drain", "return", "polish", "waste", "fresh", "filter"].includes(edgeById[e].kind));
    if (sensorFlow && mainFlow) bad2 = bad2 ?? `${id} t=${f.t}`;
    if (sensorFlow) { const sp = f.open.filter((v) => /^SP\d$/.test(v)), sr = f.open.filter((v) => /^SR\d$/.test(v));
      if (f.phase !== "AIR PURGE" && !(sp.length === 1 && sr.length === 1 && sp[0][2] === sr[0][2] && +sp[0][2] === f.plc.kettle)) bad3 = bad3 ?? `${id} t=${f.t}`; }
  }
  ok(!bad, `no flow through the sensor branch during drain / filter / return / discard / refill${bad ? ` (${bad})` : ""}`);
  ok(!bad2, `sample branch and main loop never flow at the same time${bad2 ? ` (${bad2})` : ""}`);
  ok(!bad3, `pickup valve k, return valve k and KETTLE_ID agree whenever the sensor flows${bad3 ? ` (${bad3})` : ""}`);
  const n = Object.values(runs).flatMap((r) => r.frames).filter((f) => f.flow.includes("SNS")).length;
  ok(n > 300, `sensor flow exists in the sample phases (${n} s over all scenarios)`);
  ok(runs.normal.frames.some((f) => f.phase === "AIR PURGE" && f.flow.includes("AIR_JS") && f.flow.includes("SNS")), "normal: end-of-shift air purge goes through the sensor into the kettle");
}

// ---- 7. geometry (design rules from the layout, not from a flag)
{
  const g = geometricInvariants();
  ok(g.dedicatedBranch && g.sensorNeighbourKinds.every((k) => ["sample", "sample_return", "sensor"].includes(k)), `Rule 1: sensor only on the dedicated sample branch (neighbour pipe kinds: ${g.sensorNeighbourKinds.join(", ")}; not drain/return)`);
  ok(!g.p2DischargeReachesPumpSuction && g.p2DischargeTanks.join() === "K1,K2,K3" && !g.p1DischargeReachesSensor, `Rule 2: no pump-discharge-to-suction recirculation past the sensor (sample pump discharge ends only in kettles ${g.p2DischargeTanks.join("/")}; main pump never reaches the sensor)`);
  ok(g.upwardVertical && Math.abs(g.axisLengthMm - C.spool.lengthMm) < 0.01, `Rule 3: vertical upward flow through the sensor (inlet z ${edgeById.SNS.pts[0][2].toFixed(3)} < outlet z ${edgeById.SNS.pts[1][2].toFixed(3)} m, spool ${g.axisLengthMm.toFixed(0)} mm = contract)`);
  ok(Object.values(DEAD_VOLUME_ML).every((v) => v <= V_DEAD_REGISTER_ML) && V_DEAD_REGISTER_ML >= C.HR.find((r) => r.name === "DEAD_VOLUME_ML").def, `dead volume: DEAD_VOLUME_ML ${V_DEAD_REGISTER_ML} mL covers the computed worst path ${Math.max(...Object.values(DEAD_VOLUME_ML)).toFixed(0)} mL`);
}

// ---- 8. sensor model: error budget, flags
{
  const errs = [];
  for (let seed = 1; seed <= 300; seed++) for (const tpm of [4, 12, 24, 32]) for (const profile of [0, 1]) {
    const s = new OilSensor({ seed }); s.write("OIL_PROFILE", profile);
    for (let i = 0; i < 12; i++) s.tick(1, { branch: { tpm, ntu: 20, T: 170, w: 0, cf: 0, fill: 1, profile, fouling: 2 } });
    errs.push(s.ir.TPM * 0.01 - tpm);
  }
  const within = errs.filter((e) => Math.abs(e) <= C.accuracyTpm).length / errs.length, sd = Math.sqrt(errs.reduce((a, e) => a + e * e, 0) / errs.length);
  ok(within >= 0.95 && sd <= C.accuracyTpm / 2, `accuracy: ${(100 * within).toFixed(1)} % of ${errs.length} readings within +/-${C.accuracyTpm} % TPM (k = 2 target), sigma ${sd.toFixed(2)} %TPM <= ${C.accuracyTpm / 2}`);
  const flagIn = (id, name, pred = () => true) => runs[id].frames.some((f) => flag(f, name) && pred(f));
  ok(flagIn("torn", "TORN_FILTER") && runs.torn.meta.results.some((x) => x.torn && x.kettle === 2 && x.post), "torn: TORN_FILTER on the post-filter sample of K2 from the turbidity channel");
  ok(runs.torn.meta.results.filter((x) => x.torn).every((x) => x.ntuTruth >= TORN_NTU_THRESHOLD * 0.8), "torn: every breach alarm has a real turbidity behind it");
  ok(["normal", "boilout", "tallow", "skip", "fouling"].every((id) => !flagIn(id, "TORN_FILTER") ) , "no torn-filter flag in any scenario without a torn pad");
  const t2 = runs.torn.meta.results.filter((x) => x.kettle === 2 && x.valid); ok(t2.length >= 2 && !t2[t2.length - 1].torn, "torn: after the pad is replaced K2 is clean again");
  ok(flagIn("boilout", "CIP_DETECTED", (f) => f.sens.medium === 4 && val(f, "MEDIUM_CLASS") === 4), "boilout: CIP_DETECTED with MEDIUM_CLASS 4 during the CIP pulse");
  ok(runs.boilout.frames.every((f) => !(flag(f, "WATER_IN_OIL") && f.sens.medium === 4)) && runs.boilout.frames.every((f) => !flag(f, "WATER_IN_OIL") || f.branch.w > 0.05 || f.branch.cf > 0), "WATER_IN_OIL only outside CIP and only with water behind it");
  const wset = runs.boilout.frames.filter((f) => flag(f, "WATER_IN_OIL")), last = runs.boilout.frames[runs.boilout.frames.length - 1];
  ok(wset.length > 40 && !flag(last, "WATER_IN_OIL"), `boilout: WATER_IN_OIL (bit 12) set for ${wset.length} s after the refill and cleared after dehydration`);
  const fo = runs.fouling.frames; const fi = fo.findIndex((f) => flag(f, "FOULING")), fl = fo[fo.length - 1];
  ok(fi > 0 && !flag(fl, "FOULING") && val(fl, "FOULING_INDEX") < 5, `fouling: FOULING from t = ${fo[fi]?.t}, cleared by the CIP pulse (index ${val(fl, "FOULING_INDEX").toFixed(1)} %)`);
  ok(runs.fouling.events.some((e) => /service request/.test(e.text)), "fouling: service request raised");
  const sk = runs.skip; ok(sk.events.some((e) => /stale latch rejected/.test(e.text)) && sk.meta.results.filter((x) => x.valid).every((x) => x.ack === x.seq), "skip: the stale latch of the previous kettle is rejected (ACK != SEQ), nothing wrong is accepted");
  const sp = sk.meta.pulses.find((p) => p.kettle === 1), sr = sk.meta.results.find((x) => x.kettle === 1);
  ok(sp && sr && sr.t - sp.t >= sp.sensorPurge, `skip: the K1 result is accepted ${sr?.t - sp?.t} s after the switch, not before the sensor's own ${sp?.sensorPurge} s purge`);
}

// ---- 10. determinism
{
  const a = simulate("normal", { perturb }), b = simulate("normal", { perturb });
  const h = (r) => createHash("sha256").update(JSON.stringify(r.frames.map((f) => [f.ir, f.k.map((k) => k.tpm)])) + JSON.stringify(r.events)).digest("hex");
  ok(h(a) === h(b), "determinism: two runs of `normal` give identical registers, kettle values and events");
  ok(Object.values(runs).every((r) => r.meta.finished), "every scenario script runs to its end");
}
console.log(`\n${n - fails}/${n} checks passed${perturb ? ` (perturb=${perturb})` : ""}`);
process.exit(fails ? 1 : 0);
