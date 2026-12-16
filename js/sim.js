// Deterministic simulation of the concept machine: plant (kettles, sump, filter, branch fluid, valve graph) + oil sensor firmware +
// FB_OilSensorSupervisor + machine sequencer. 1 s tick. simulate(id, { perturb }) -> { frames, events, haccp, meta }.
import { SPEC as C } from "./spec.js";
import { rng, PROFILES, NTU_BASE, TORN_NTU_THRESHOLD, FOULING_FLAG_PCT } from "./model.js";
import { OilSensor, STATE as ST } from "./sensor.js";
import { FBSupervisor, PLC_DEFAULTS, PLC_STATES } from "./plc.js";
import { solveFlow, sampleKettle, DEAD_VOLUME_ML, V_DEAD_REGISTER_ML, KETTLES } from "./layout.js";
import { SCENARIOS } from "./scenarios.js";

export const DT = 1, T0_UTC = Date.UTC(2026, 11, 16, 6, 0, 0);
const F = C.FLAGS, bit = (w, n) => ((w >> F[n]) & 1) === 1;
const Q_LPM = 15, Q_MLS = Q_LPM * 1000 / 60;
export const KETTLE_L = 20, TRANSFER_LPS = KETTLE_L / 60;
export const TIMES = { drain: 60, polish: 45, ret: 60, hold: 5, cip: 60 };

function* wait(n) { for (let i = 0; i < n; i++) yield; }
function* until(fn, max = 4000) { let i = 0; while (!fn() && i++ < max) yield; }

export function simulate(id, { perturb = null } = {}) {
  const sc = SCENARIOS[id]; if (!sc) throw new Error(`unknown scenario ${id}`);
  const R = rng(sc.seed);
  const sensor = new OilSensor({ seed: sc.seed + 100, perturb }), fb = new FBSupervisor({ perturb });
  const frames = [], events = [], haccp = [], results = [], pulses = [];
  const W = { t: 0, open: new Set(), run: new Set(), phase: "idle", job: "", cmd: { kettle: 1, post: false, switch: false, request: false, release: false, skip: false, mode: 0, endShift: false },
    kettles: KETTLES.map((k, n) => ({ id: k.id, profile: k.profile, T: 175, tpm: 10, ntu: 20, L: KETTLE_L, cf: 0, w: 0, cooks: 0, frying: true, heat: true, setpoint: PROFILES[k.profile].setpoint, kTpm: 0.003, ...sc.kettles[n], lastBatch: 0 })),
    sump: { L: 0, tpm: 0, ntu: 0, T: 25, w: 0, cf: 0 }, filter: { torn: false }, filterLock: false,
    branch: { tpm: 10, ntu: 20, T: 25, w: 0, cf: 0, fill: 0, profile: 0, fouling: 2.0, ...sc.branch }, foul: sc.branch?.fouling ?? 2.0,
    skipArmed: false, kettleWork: new Set(), pq: [], lastPhaseNote: "" };
  const ev = (sev, text) => events.push({ t: W.t, sev, text });
  const flowCache = new Map();
  let stateAge = 0, flow = new Set(), sampling = 0, lastSeq = 0, stalePrev = false, pulseStart = null, resultDone = true, lastResult = null;

  // ---------------------------------------------------------------- plant
  const mix = (a, b, wa, wb) => (a * wa + b * wb) / (wa + wb);
  function plantStep() {
    const B = W.branch;
    for (const k of W.kettles) {
      const prof = PROFILES[k.profile], offline = W.kettleWork.has(k.id);
      if (k.L > 0.5) {
        const sp = k.cf > 0.5 ? 98 : k.setpoint;
        if (k.heat && !offline) { let rate = k.profile === 3 ? 0.12 : 0.30; if (k.profile === 3 && k.T > 40 && k.T < 48) rate = 0.03;
          k.T += Math.max(-0.2, Math.min(rate, (sp - k.T) * 0.05)); }
        else if (!k.heat || offline) k.T += (25 - k.T) * (1 - Math.exp(-1 / 2400));
        k.T += R.n() * 0.03;
        if (k.frying && !offline && k.cf < 0.5) {
          k.tpm += k.kTpm * DT; k.ntu += 0.35 * Math.max(0, 1 - k.ntu / 150) * DT; k.frying = true;
          if (W.t - k.lastBatch >= 20) { k.cooks++; k.lastBatch = W.t; }
        }
        if (k.w > 0 && k.T > 105) k.w *= Math.exp(-DT / 60);
      }
    }
    // transfers driven by the solved flow
    const S = W.sump;
    for (const k of W.kettles) {
      if (flow.has(`D${k.id}`) && k.L > 0) { const d = Math.min(k.L, TRANSFER_LPS);
        S.tpm = mix(S.tpm, k.tpm, S.L, d); S.ntu = mix(S.ntu, k.ntu, S.L, d); S.T = mix(S.T, k.T, S.L, d); S.w = mix(S.w, k.w, S.L, d); S.cf = mix(S.cf, k.cf, S.L, d); S.L += d; k.L -= d; }
      if (flow.has(`R${k.id}`) && S.L > 0) { const d = Math.min(S.L, TRANSFER_LPS);
        k.tpm = mix(k.tpm, S.tpm, k.L, d); k.ntu = mix(k.ntu, S.ntu, k.L, d); k.T = mix(k.T, S.T, k.L, d); k.w = mix(k.w, S.w, k.L, d); k.cf = mix(k.cf, S.cf, k.L, d); k.L += d; S.L -= d; }
    }
    if (flow.has("FRS")) { const d = TRANSFER_LPS, f = PROFILES[W.fillProfile ?? 0].freshTpm;
      S.tpm = mix(S.tpm, f, S.L, d); S.ntu = mix(S.ntu, NTU_BASE, S.L, d); S.T = mix(S.T, 80, S.L, d); S.w = mix(S.w, W.freshWater ?? 0, S.L, d); S.cf = mix(S.cf, 0, S.L, d); S.L += d; }
    if (flow.has("WST") && S.L > 0) S.L = Math.max(0, S.L - TRANSFER_LPS);
    if (flow.has("POL")) S.ntu = W.filter.torn ? Math.min(900, S.ntu + 14) : NTU_BASE + (S.ntu - NTU_BASE) * 0.93;
    if (S.L < 0.01) S.L = 0;
    if (S.L > 0) S.T += (25 - S.T) * (1 - Math.exp(-DT / 900));
    // branch fluid in the sensor bore
    const kk = sampling && flow.has("SNS") ? W.kettles[sampling - 1] : null;
    if (kk) {
      const tauM = Math.max(DEAD_VOLUME_ML[sampling] / Q_MLS, 0.5), x = 1 - Math.exp(-DT / tauM), xT = 1 - Math.exp(-DT / 4);
      B.fill = Math.min(1, B.fill + DT / tauM);
      B.tpm += (kk.tpm - B.tpm) * x; B.ntu += (kk.ntu - B.ntu) * x; B.w += (kk.w - B.w) * x; B.cf += (kk.cf - B.cf) * x; B.T += (kk.T - B.T) * xT; B.profile = kk.profile;
      if (kk.cf < 0.5 && kk.T > 100) W.foul += (sc.foulRate ?? 0.004) * (kk.tpm / 24) * DT;
      if (kk.cf > 0.5) W.foul = Math.max(1, W.foul * Math.exp(-DT / 25));
    } else if (flow.has("AIR_JS")) { B.fill = Math.max(0, B.fill - DT / 6); }
    else B.T = 25 + (B.T - 25) * Math.exp(-DT / 900);
    B.fouling = W.foul;
  }

  // ---------------------------------------------------------------- valves / pumps / PLC
  const setValves = (open, run) => { W.open = new Set(open); W.run = new Set(run); };
  const applyHardware = () => {
    // sample branch follows the PLC enable (never the other way round); main-loop valves follow the sequencer
    const open = new Set(W.mainOpen ?? []), run = new Set(W.mainRun ?? []);
    if (W.sampleReq && (fb.o.xSampleBranchEnable || W.forceCip || W.perturbOpen)) { open.add(`SP${W.sampleReq}`); open.add(`SR${W.sampleReq}`); run.add("P2"); sampling = W.sampleReq; } else sampling = 0;
    if (W.airReq) { open.add("VAIR"); open.add(`SR${W.airReq}`); run.add("AIR"); }
    W.open = open; W.run = run;
    const key = [...open].sort().join() + "|" + [...run].sort().join();
    if (!flowCache.has(key)) flowCache.set(key, [...solveFlow(open, run)].sort());
    const fa = flowCache.get(key); flow = new Set(fa); W.flowArr = fa;
  };
  const plcInputs = () => {
    const c = W.cmd, k = W.kettles[c.kettle - 1], ir = sensor.ir;
    return { xEnable: true, xValveSwitched: c.switch, uiKettleId: c.kettle, xSampleRequest: c.request, xManualRelease: c.release, xLockoutAllProfiles: false, uiOilProfileId: k.profile,
      rVDeadMl: V_DEAD_REGISTER_ML, rPumpFlowLpm: Q_LPM, rKettleTempC: k.T, xKettleTempValid: true, ...PLC_DEFAULTS, uiTpmLimitRegRaw: sensor.hr.TPM_LIMIT,
      xPostFilterSample: c.post, xEndOfShift: c.endShift, xCommOk: true, xSkipHoldoff: c.skip, uiTpmLatchedRaw: ir.TPM_LATCHED, iOilTempRaw: ir.OIL_TEMP > 32767 ? ir.OIL_TEMP - 65536 : ir.OIL_TEMP,
      uiFillRaw: ir.FILL_LEVEL, uiNirNtu: ir.TURBIDITY, wStatusFlags: ir.STATUS_FLAGS, uiSensorState: ir.STATE, uiSeqAck: ir.SEQ_ACK };
  };
  function plcScan() {
    const i = plcInputs(), o = fb.scan(i, DT), c = W.cmd;
    c.switch = false; c.request = false; c.release = false; c.skip = false;
    // PLC register writes reach the sensor one tick later
    W.pq.push([["OIL_PROFILE", W.kettles[c.kettle - 1].profile], ["TPM_LIMIT", o.uiTpmLimitWrite / 10], ["DEAD_VOLUME_ML", V_DEAD_REGISTER_ML], ["PUMP_FLOW_LPM", Q_LPM], ["KETTLE_ID", o.uiKettleIdOut],
      ["SEQ", o.uiValveSwitchSeq], ["MODE_COMMAND", W.forceCip ? 1 : o.uiModeCommand]]);
    return o;
  }

  // result handling (what the PLC does with a valid latch)
  function handleResult(o) {
    const fl = sensor.ir.STATUS_FLAGS, k = W.kettles[o.uiKettleIdOut - 1], water = bit(fl, "WATER_IN_OIL"), cip = bit(fl, "CIP_DETECTED");
    const res = { t: W.t, kettle: o.uiKettleIdOut, post: W.cmd.post, valid: o.xResultValid, tpm: o.rTpmPct, ack: sensor.ir.SEQ_ACK, seq: o.uiValveSwitchSeq, flags: fl, water, cip,
      discard: false, torn: false, noResult: o.xNoResultAlarm, truth: k.tpm, ntuTruth: k.ntu, T: sensor.ir.OIL_TEMP * 0.1, foulFlag: bit(fl, "FOULING") };
    if (o.xResultValid) {
      haccp.push({ t: W.t, utc: T0_UTC + W.t * 1000, kettle_id: res.kettle, tpm_latched_pct: +o.rTpmPct.toFixed(2), oil_temp_c: +(sensor.ir.OIL_TEMP * 0.1).toFixed(1), status_flags: fl, oil_profile_id: k.profile });
      ev("plc", `result K${res.kettle}: TPM ${o.rTpmPct.toFixed(2)} % (ACK ${res.ack} = SEQ ${res.seq}), ${res.T.toFixed(1)} C`);
      if (water) ev("warn", `K${res.kettle}: WATER_IN_OIL set, TPM ${o.rTpmPct.toFixed(1)} % is not valid for a discard decision`);
      else if (cip) ev("warn", `K${res.kettle}: CIP_DETECTED, TPM not evaluated`);
      else if (o.xDiscardRequest) { res.discard = true; ev("alarm", `DISCARD request K${res.kettle}: TPM ${o.rTpmPct.toFixed(2)} % >= limit ${(sensor.hr.TPM_LIMIT * 0.1).toFixed(1)} %`); }
      if (o.xTornFilterAlarm) { res.torn = true; ev("alarm", `TORN FILTER (turbidity): ${sensor.ir.TURBIDITY} idx after filtration of K${res.kettle}; filtration stopped`); }
      if (res.foulFlag && !W.foulNoted) { W.foulNoted = true; ev("warn", `FOULING: fouling index ${(sensor.ir.FOULING_INDEX * 0.1).toFixed(1)} %, sensor cleaning (CIP) advised, turbidity reads low`); }
    } else if (o.xNoResultAlarm) ev("alarm", `no valid latch for SEQ ${o.uiValveSwitchSeq} (xNoResultAlarm)`);
    results.push(res); lastResult = res; return res;
  }

  // ---------------------------------------------------------------- sequencer building blocks (generators)
  const K = (n) => W.kettles[n - 1];
  const phase = (p, job) => { W.phase = p; if (job !== undefined) W.job = job; };
  function* drain(n, toWaste = false) {
    phase(toWaste ? "DISCARD" : "DRAIN", `K${n}`); W.kettleWork.add(n); W.mainOpen = [`D${n}`]; W.mainRun = ["GRAV"];
    yield* until(() => K(n).L < 0.05); ev("info", `K${n} drained`);
    if (toWaste) { W.mainOpen = ["VW"]; W.mainRun = ["P1"]; yield* until(() => W.sump.L < 0.05); W.mainOpen = []; W.mainRun = []; }
    else { W.mainOpen = []; W.mainRun = []; }
  }
  function* polish(n) { phase("FILTER", `K${n}`); W.mainOpen = ["VPOL"]; W.mainRun = ["P1"]; yield* wait(TIMES.polish); W.mainOpen = []; W.mainRun = []; }
  function* giveBack(n, { top = true } = {}) {
    phase("RETURN", `K${n}`); W.fillProfile = K(n).profile;
    W.mainOpen = top ? [`R${n}`, "VF"] : [`R${n}`]; W.mainRun = ["P1"];
    if (perturb === "flow") { W.sampleReq = n; W.perturbOpen = true; }          // perturbation: sample branch left open during the return
    if (top) { yield* wait(3); W.mainOpen = [`R${n}`]; }            // ~1 L fresh-oil top-up (5 %)
    yield* until(() => W.sump.L < 0.05 || K(n).L >= KETTLE_L - 0.01);
    W.mainOpen = []; W.mainRun = []; W.kettleWork.delete(n); K(n).cooks = 0; K(n).L = Math.min(K(n).L, KETTLE_L);
    if (perturb === "flow") { W.sampleReq = 0; W.perturbOpen = false; }
  }
  function* refill(n, { water = 0 } = {}) {
    phase("REFILL", `K${n}`); W.fillProfile = K(n).profile; W.freshWater = water; K(n).tpm = PROFILES[K(n).profile].freshTpm; K(n).ntu = NTU_BASE;
    W.mainOpen = [`R${n}`, "VF"]; W.mainRun = ["P1"]; yield* until(() => K(n).L >= KETTLE_L - 0.01); W.mainOpen = []; W.mainRun = []; W.freshWater = 0; W.kettleWork.delete(n); K(n).cooks = 0; K(n).w = water;
    ev("info", `K${n} refilled with fresh oil (${PROFILES[K(n).profile].short}${water ? `, residual water ${water} vol %` : ""})`);
  }
  // sample pulse (post = directly after a filtration of this kettle); returns the PLC result
  function* sample(n, { post = false, request = false, skip = false } = {}) {
    phase("SAMPLE", `K${n}`); W.cmd.kettle = n; W.cmd.post = post; W.sampleReq = n; resultDone = false;
    const tSw = W.t; pulseStart = tSw;
    if (request) W.cmd.request = true; else W.cmd.switch = true;
    if (skip) { W.cmd.skip = true; ev("warn", `operator forces the PLC past PURGE_HOLDOFF (HMI override) on K${n}`); }
    yield;                                                         // the scan that sees the edge
    for (;;) {
      yield* until(() => (fb.o.iPlcState === 3 && resultDone) || fb.o.iPlcState === 4, 600);
      if (fb.o.iPlcState === 4) {
        ev("alarm", `COLD_FAT_LOCKOUT K${n}: solid-fat profile, pipe filled, kettle ${K(n).T.toFixed(1)} C < ${PLC_DEFAULTS.rClearPointC + PLC_DEFAULTS.rMarginK} C; sample branch inhibited, main loop unaffected`);
        yield* until(() => fb.o.iPlcState !== 4, 3000);
        ev("info", `lockout released (kettle ${K(n).T.toFixed(1)} C), sample re-requested`);
        W.cmd.request = true; yield; continue;
      }
      break;
    }
    const res = lastResult; yield* wait(TIMES.hold); W.sampleReq = 0; return res;
  }
  function* airPurge(n) { phase("AIR PURGE", `K${n}`); W.cmd.endShift = true; W.airReq = n; ev("info", "end of shift: air purge of the sample branch (MODE_COMMAND 3)"); yield* wait(12); W.airReq = 0; W.cmd.endShift = false; }
  function* cipPulse(n) {
    phase("CIP", `K${n}`); W.forceCip = true; W.sampleReq = n; ev("info", `sensor CIP pulse through the branch with kettle ${n} caustic (FORCE_CIP)`);
    yield* wait(TIMES.cip); W.forceCip = false; W.sampleReq = 0; ev("info", "CIP pulse finished");
  }
  function* boilout(n, { refillWater = 0.9 } = {}) {
    yield* drain(n, true);
    phase("BOIL-OUT", `K${n}`); const k = K(n); k.L = KETTLE_L; k.cf = 1; k.w = 0; k.T = 60; k.heat = true; k.frying = false; W.kettleWork.delete(n);
    ev("info", `K${n}: caustic (NaOH) filled, heating to 98 C`);
    yield* until(() => k.T >= 96, 2000);
    yield* cipPulse(n);
    phase("BOIL-OUT", `K${n}`); k.heat = false; W.kettleWork.add(n); k.cf = 1;
    yield* drain(n, true); k.cf = 0; ev("info", `K${n}: caustic drained to waste, rinsed`);
    yield* refill(n, { water: refillWater }); k.heat = false; k.frying = true;          // heater stays off until the sample: a stable temperature is needed for the latch
  }
  // ---------------------------------------------------------------- scenario script
  const ctx = { W, K, ev, wait, until, drain, polish, giveBack, refill, sample, airPurge, boilout, cipPulse, phase, fb, sensor, flowOf: () => flow, perturb, TIMES,
    cycle: function* (n, opts = {}) { yield* drain(n); if (opts.beforePolish) opts.beforePolish(); yield* polish(n); yield* giveBack(n); return yield* sample(n, { post: true }); },
    discardAndRefill: function* (n) { yield* wait(15); ev("info", `operator confirms discard of K${n}`); yield* drain(n, true); yield* refill(n);
      ev("info", `K${n}: fresh oil heats to ${PROFILES[K(n).profile].setpoint} C before it is sampled`); yield* until(() => K(n).T >= PROFILES[K(n).profile].setpoint - 2.5, 2000); yield* wait(15); } };
  const script = sc.script(ctx);

  // ---------------------------------------------------------------- main loop
  let scriptDone = false, tail = 0;
  ev("info", `PLC init: DEAD_VOLUME_ML ${V_DEAD_REGISTER_ML} mL (computed from the layout, worst pickup path ${Math.round(Math.max(...Object.values(DEAD_VOLUME_ML)))} mL), PUMP_FLOW_LPM ${Q_LPM}, TPM limit 24.0 %`);
  const maxT = sc.maxT ?? 3000;
  for (let n = 0; n < maxT; n++) {
    W.t = n * DT;
    // 1. sensor receives last tick's PLC writes, then measures
    if (W.pq.length >= 2) for (const [name, v] of W.pq.shift()) sensor.write(name, v);          // bus latency: PLC writes reach the sensor 2 ticks later
    // 2. sequencer decides this tick's hardware commands
    if (!scriptDone) { const r = script.next(); if (r.done) scriptDone = true; }
    applyHardware(); plantStep();
    sensor.tick(DT, { branch: W.branch });
    for (const e of sensor.events.splice(0)) ev(e.sev, e.text);
    // 3. PLC scan
    const o = plcScan();
    if (fb.switchedNow) pulses.push({ t: W.t, kettle: o.uiKettleIdOut, seq: o.uiValveSwitchSeq, purgeS: o.uiTPurgeS, pulseS: o.uiTPulseS, sensorPulse: sensor.ir.PULSE_ACTIVE_S, sensorPurge: sensor.tm.purge });
    if (o.xStaleLatchRejected && !stalePrev) ev("warn", `stale latch rejected: sensor shows LATCH_VALID for ACK ${sensor.ir.SEQ_ACK}, PLC waits for SEQ ${o.uiValveSwitchSeq}`);
    stalePrev = o.xStaleLatchRejected;
    stateAge = o.iPlcState === 3 ? stateAge + 1 : 0;
    if (stateAge === 2 && !resultDone) { handleResult(o); resultDone = true; }          // the RESULT outputs are computed in the scan after the transition
    if (o.iPlcState !== W.lastPlc) { ev("plc", `PLC state ${PLC_STATES[o.iPlcState]}`); W.lastPlc = o.iPlcState; }
    if (o.xLockoutTimeoutAlarm && !W.lockAlarm) { W.lockAlarm = true; ev("alarm", "lockout timeout alarm"); }
    // 4. record
    const img = sensor.images();
    frames.push({ t: W.t, phase: W.phase, job: W.job, sampleK: sampling, open: [...W.open], run: [...W.run], flow: W.flowArr,
      k: W.kettles.map((k) => ({ T: k.T, tpm: k.tpm, ntu: k.ntu, L: k.L, cf: k.cf, w: k.w, cooks: k.cooks, frying: k.frying && !W.kettleWork.has(k.id) && k.cf < 0.5 && k.L > 1 })),
      sump: { L: W.sump.L, tpm: W.sump.tpm, ntu: W.sump.ntu }, branch: { fill: W.branch.fill, T: W.branch.T, tpm: W.branch.tpm, cf: W.branch.cf, w: W.branch.w },
      foul: W.foul, torn: W.filter.torn,
      plc: { state: o.iPlcState, seq: o.uiValveSwitchSeq, kettle: o.uiKettleIdOut, enable: o.xSampleBranchEnable, inhibit: o.xPrimingInhibit, lowSpeed: o.xLowSpeedPriming, hotOk: o.xHotPrimingAllowed, tPurge: o.uiTPurgeS, tPulse: o.uiTPulseS,
        valid: o.xResultValid, discard: o.xDiscardRequest, torn: o.xTornFilterAlarm, noResult: o.xNoResultAlarm, stale: o.xStaleLatchRejected, pulseElapsed: o.xPulseElapsed, holdoffEt: fb.tonHoldoff.et, melt: o.xMeltSignature },
      sens: { state: sensor.state, ack: sensor.ack, medium: sensor.medium, latchValid: sensor.latchValid, purgeLeft: sensor.purgeLeft, stableT: sensor.stableT, tpmLive: sensor.tpmF, fill: sensor.fill },
      ir: img.ir, hr: img.hr });
    if (scriptDone && ++tail > (sc.tail ?? 20)) break;
  }
  const meta = { id, title: sc.title, seed: sc.seed, perturb, duration: frames.length - 1, dt: DT, vDead: V_DEAD_REGISTER_ML, deadVolumes: DEAD_VOLUME_ML, qLpm: Q_LPM, layout: sensor.layout,
    pulses, results, finished: scriptDone, T0_UTC };
  return { frames, events, haccp, meta };
}
