// Firmware model of the inline oil-quality sensor (concept): register image, STATE machine, STATUS_FLAGS, stability latch,
// sequence handshake (SEQ -> PURGE_HOLDOFF -> ACK), cold-fat flags, water / cleaning / fouling / torn-filter flags.
// Behavioural model only: the measurement is the true value plus seeded per-unit deviations and noise.
import { SPEC as C } from "./spec.js";
import { rng, PROFILES, tPurge, tPulse, COND_OIL, COND_PER_VOLPCT, COND_CAUSTIC, WATER_COND_THRESHOLD, WATER_TPM_PER_VOLPCT, TORN_NTU_THRESHOLD, FOULING_FLAG_PCT, TEMP_ERR_PER_K } from "./model.js";

const F = C.FLAGS, ST = Object.fromEntries(Object.entries(C.STATES).map(([k, v]) => [v, +k]));
export const STATE = ST;
// register layout used by this sensor model. --perturb=regmap swaps two input registers (the map test must notice).
export function registerLayout(perturb) {
  const ir = C.IR.map((r) => ({ name: r.name, offset: r.offset, scale: r.scale, type: r.type }));
  const hr = C.HR.map((r) => ({ name: r.name, offset: r.offset, scale: r.scale, type: r.type }));
  if (perturb === "regmap") { const a = ir.find((r) => r.name === "STATUS_FLAGS"), b = ir.find((r) => r.name === "STATE"); [a.offset, b.offset] = [b.offset, a.offset]; }
  return { ir, hr };
}
const clampRaw = (v, type) => { const r = Math.round(v); return type === "int16" ? Math.max(-32768, Math.min(32767, r)) : Math.max(0, Math.min(65535, r)); };

export class OilSensor {
  constructor({ seed = 1, perturb = null } = {}) {
    this.perturb = perturb; this.rnd = rng(seed);
    this.layout = registerLayout(perturb);
    this.dev = { temp: this.rnd.n() * 0.5, slope: this.rnd.n() * 0.015, zero: this.rnd.n() * 0.5 };   // seeded per-unit deviations: temperature term, slope, zero offset (% TPM)
    this.hr = Object.fromEntries(C.HR.map((r) => [r.name, Math.round(r.def / r.scale)]));
    this.ir = Object.fromEntries(C.IR.map((r) => [r.name, 0]));
    this.state = ST.INIT; this.t = 0; this.lastSeq = this.hr.SEQ; this.ack = 0; this.kettleId = 1;
    this.purgeLeft = 0; this.sampleT = 0; this.stableT = 0; this.latchValid = false; this.latchedTpm = 0; this.aeration = false;
    this.win = []; this.Tm = 25; this.tpmF = 0; this.dtpm = 0; this.dT = 0; this.uptimeH = 1234; this.events = [];
  }
  get cfg() { const h = this.hr; return { profile: h.OIL_PROFILE, limit: h.TPM_LIMIT * 0.1, vDead: h.DEAD_VOLUME_ML, q: h.PUMP_FLOW_LPM * 0.1, purgeOv: h.PURGE_OVERRIDE_S, pulseOv: h.PULSE_OVERRIDE_S,
    lockT: h.COLD_LOCKOUT_T * 0.1, filled: h.FILLED_LEVEL * 0.1, empty: h.EMPTY_LEVEL * 0.1, mode: h.MODE_COMMAND }; }
  timing() {
    const c = this.cfg; let purge = tPurge(c.vDead, Math.max(c.q, 0.1)); if (c.purgeOv > 0) purge = c.purgeOv;
    let pulse = tPulse(purge);
    if (c.pulseOv > 0) { if (c.pulseOv >= purge + C.control.pulseMinMargin) pulse = c.pulseOv; else this.note("PULSE_OVERRIDE_S rejected: below purge time + 10 s"); }
    if (this.perturb === "pulse") pulse = purge + 5;
    return { purge, pulse };
  }
  note(text) { if (this._lastNote !== text) this.events.push({ sev: "sensor", text }); this._lastNote = text; }
  write(name, value) { const r = C.HR.find((x) => x.name === name); this.hr[name] = clampRaw(value / r.scale, r.type); }   // PLC register writes (they arrive late, like a bus cycle)

  // env.branch: the fluid in the sensor bore {tpm, ntu, T, w, cf, fill, profile, fouling}
  tick(dt, env) {
    const b = env.branch, c = this.cfg, tm = this.timing(); this.t += dt; this.uptimeH += dt / 3600;
    const prevTm = this.Tm; this.Tm += (b.T - this.Tm) * (1 - Math.exp(-dt / 2.2)); const Tn = this.Tm + this.rnd.n() * 0.03; this.dT = (this.Tm - prevTm) / dt;
    const prof = PROFILES[c.profile], fill = b.fill * 100;
    const cond = b.fill * ((1 - b.cf) * (COND_OIL + COND_PER_VOLPCT * b.w) + b.cf * COND_CAUSTIC);
    const ntu = Math.max(0, b.ntu * (1 - 0.012 * b.fouling) * b.fill + this.rnd.n() * 1.5);
    // what is in the bore: classes from fill and cleaning-solution content; "solid fat" comes from profile + temperature, never from the signal
    const medium = fill < c.empty ? 0 : fill < c.filled ? 1 : b.cf > 0.5 ? 4 : (prof.solid && Tn < C.control.lockout.clearC ? 2 : 3);
    const liquidOil = medium === 3 || medium === 2;
    const coldSolidNow = prof.solid && Tn < c.lockT && fill >= c.filled;      // cold-fat condition: the TPM of a possibly solid fill is not reported
    // measured TPM = true value (+ water bias) + per-unit deviations (zero, slope, residual temperature error) + noise
    const trueTpm = b.tpm + b.w * WATER_TPM_PER_VOLPCT;
    const tpmRaw = liquidOil && !coldSolidNow ? Math.max(0, Math.min(40, trueTpm * (1 + this.dev.slope) + this.dev.zero + this.dev.temp * TEMP_ERR_PER_K * (Tn - prof.setpoint) / 10 + this.rnd.n() * 0.05)) : 0;
    this.win.push({ tpm: tpmRaw, T: Tn }); if (this.win.length > 5) this.win.shift();
    this.tpmF = this.win.reduce((s, x) => s + x.tpm, 0) / this.win.length;
    let slopeTpm = 0, slopeT = 0;
    if (this.win.length === 5) { const xs = [0, 1, 2, 3, 4], xm = 2, den = xs.reduce((s, x) => s + (x - xm) ** 2, 0);
      slopeTpm = xs.reduce((s, x, i) => s + (x - xm) * this.win[i].tpm, 0) / den / dt; slopeT = xs.reduce((s, x, i) => s + (x - xm) * this.win[i].T, 0) / den / dt; }
    this.dtpm = slopeTpm; this.dTs = slopeT;

    // ---- sequence handshake (a change of SEQ starts PURGE_HOLDOFF; ACK is echoed when it starts)
    const seq = this.hr.SEQ, cipNow = c.mode === 1 || medium === 4;
    if (this.state !== ST.INIT && seq !== this.lastSeq && !cipNow) {
      this.lastSeq = seq; this.kettleId = this.hr.KETTLE_ID; this.ack = seq; this.latchValid = false; this.aeration = false; this.stableT = 0; this.sampleT = 0; this.win = this.win.slice(-1);
      this.purgeLeft = this.perturb === "purge" ? 0 : tm.purge; this.state = this.perturb === "purge" ? ST.SAMPLING : ST.PURGE; this.pulseT = 0;
      this.events.push({ sev: "sensor", text: `new SEQ ${seq}: KETTLE_ID ${this.kettleId}, PURGE_HOLDOFF ${this.perturb === "purge" ? 0 : tm.purge} s, ACK ${seq}` });
    }
    if (this.state === ST.INIT && this.t >= 2) this.state = ST.IDLE;
    else if (cipNow && this.state !== ST.INIT) { if (this.state !== ST.CIP) this.events.push({ sev: "sensor", text: "STATE CIP (cleaning solution detected / forced cleaning)" }); this.state = ST.CIP; this.latchValid = false; }
    else if (this.state === ST.CIP) this.state = ST.IDLE;
    if (this.state === ST.PURGE) { this.purgeLeft -= dt; this.pulseT += dt; if (this.purgeLeft <= 0) { this.state = ST.SAMPLING; this.sampleT = 0; this.stableT = 0; this.win = this.win.slice(-1); } }
    else if (this.state === ST.SAMPLING) {
      this.sampleT += dt; this.pulseT += dt;
      const coldNow = prof.solid && Tn < c.lockT;
      const ok = !coldNow && this.win.length === 5 && liquidOil && b.cf < 0.05 && fill >= c.filled && Math.abs(slopeTpm) <= C.control.latch.maxDtpm && Math.abs(slopeT) <= C.control.latch.maxDt;
      this.stableT = ok ? this.stableT + dt : 0;
      if (this.stableT >= C.control.latch.hold) { this.state = ST.STABLE_LATCHED; this.latchValid = true; this.latchedTpm = this.tpmF; this.latchedT = this.Tm;
        this.events.push({ sev: "sensor", text: `STABLE_LATCHED: TPM ${this.tpmF.toFixed(2)} % at ${this.Tm.toFixed(1)} C (SEQ ${this.ack})` }); }
      else if (this.sampleT >= C.control.latch.aerationTimeout && !this.aeration && !coldNow) { this.aeration = true; this.events.push({ sev: "sensor", text: "AERATION_TIMEOUT: no stable latch within 90 s" }); }
    }
    // idle / lockout (sensor-side flag from its own temperature: a stagnant cold branch stays flagged until the oil flows)
    const cold = Tn < c.lockT, coldSolid = prof.solid && cold && fill >= c.filled && !cipNow;
    if (this.state === ST.IDLE || this.state === ST.LOCKOUT) this.state = coldSolid ? ST.LOCKOUT : ST.IDLE;

    // ---- flags
    let flags = 0; const set = (n, on) => { if (on) flags |= 1 << F[n]; };
    // sample-derived diagnostics (TPM limit, torn filter, water) are only raised from SAMPLING or STABLE_LATCHED: PURGE_HOLDOFF ignores the readings, the oil in the bore may still be the previous kettle's
    const sampleOk = this.perturb === "flags" || this.state === ST.SAMPLING || this.state === ST.STABLE_LATCHED;
    const shown = this.state === ST.STABLE_LATCHED ? this.latchedTpm : tpmRaw;
    set("STABLE", this.state === ST.STABLE_LATCHED); set("COLD_FAT_LOCKOUT", coldSolid);
    set("COLD_FILM_ADVISORY", cold && medium === 1); set("READY_FOR_HOT_PRIMING", cold && medium === 0);
    set("PURGE_HOLDOFF", this.state === ST.PURGE); set("AERATION_TIMEOUT", this.aeration);
    set("TPM_OVER_LIMIT", sampleOk && liquidOil && shown >= c.limit && (this.state === ST.STABLE_LATCHED || this.state === ST.SAMPLING));
    set("TORN_FILTER", sampleOk && liquidOil && ntu >= TORN_NTU_THRESHOLD);
    set("CIP_DETECTED", medium === 4); set("FOULING", b.fouling >= FOULING_FLAG_PCT);
    set("LATCH_VALID", this.latchValid && this.state === ST.STABLE_LATCHED);
    if (this.perturb !== "water") set("WATER_IN_OIL", sampleOk && cond >= WATER_COND_THRESHOLD && medium !== 4 && b.fill >= 1);
    const eng = { TPM: tpmRaw, OIL_TEMP: Tn, FILL_LEVEL: fill, CONDUCTIVITY: cond, TURBIDITY: ntu, COLOUR_INDEX: 0.5 + 0.11 * b.tpm * b.fill, BOARD_TEMP: 40 + 0.1 * (this.Tm - 25),
      STATUS_FLAGS: flags, STATE: this.state, TPM_LATCHED: this.latchedTpm, STABILITY_TIMER: this.stableT, DTPM_DT: slopeTpm, DT_DT: slopeT, MEDIUM_CLASS: medium,
      FOULING_INDEX: Math.max(0, b.fouling + this.rnd.n() * 0.1), UPTIME_H: this.uptimeH, FW_VERSION: 0x0100, ERROR_CODE: 0, PULSE_ACTIVE_S: tm.pulse, SEQ_ACK: this.ack };
    for (const r of C.IR) this.ir[r.name] = clampRaw(eng[r.name] / r.scale, r.type);
    this.medium = medium; this.fill = fill; this.tm = tm;
  }
  // raw register images in the layout of this model (offset order) for frames and tests
  images() {
    const ir = new Array(C.IR.length).fill(0), hr = new Array(C.HR.length).fill(0);
    for (const r of this.layout.ir) ir[r.offset] = this.ir[r.name];
    for (const r of this.layout.hr) hr[r.offset] = this.hr[r.name];
    return { ir, hr };
  }
}
export const decode = (raw, reg) => (reg.type === "int16" && raw > 32767 ? raw - 65536 : raw) * reg.scale;
