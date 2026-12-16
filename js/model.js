// Fluid and sensing model of the concept: oil table, measurement error, water bias, timing laws, seeded random numbers.
import { SPEC } from "./spec.js";

export function rng(seed) {                 // mulberry32 + Box-Muller, deterministic
  let a = seed >>> 0, spare = null;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => { if (spare !== null) { const s = spare; spare = null; return s; } let x, y, r; do { x = 2 * u() - 1; y = 2 * u() - 1; r = x * x + y * y; } while (!r || r >= 1);
    const m = Math.sqrt(-2 * Math.log(r) / r); spare = y * m; return x * m; };
  return { u, n };
}

// Oil table: the sensor selects a row with OIL_PROFILE. The setpoint is the kettle target and the temperature of the sensor's zero calibration.
export const PROFILES = {
  0: { name: "SUNFLOWER", short: "sunflower", setpoint: 175, solid: false, freshTpm: 3.0 },
  1: { name: "RAPESEED", short: "rapeseed", setpoint: 175, solid: false, freshTpm: 3.0 },
  2: { name: "PALM", short: "palm", setpoint: 175, solid: false, freshTpm: 3.0 },
  3: { name: "TALLOW", short: "tallow", setpoint: 170, solid: true, freshTpm: 4.0 },
};
export const WATER_TPM_PER_VOLPCT = 25;      // water biases the reading high (illustrative)
export const COND_OIL = 0.02, COND_PER_VOLPCT = 10, COND_CAUSTIC = 4000;
export const WATER_COND_THRESHOLD = SPEC.control.waterConductivity, NTU_BASE = 15, TORN_NTU_THRESHOLD = SPEC.control.tornTurbidity, FOULING_FLAG_PCT = SPEC.control.foulingFlagPct;
export const TEMP_ERR_PER_K = 0.12;          // residual temperature error, % TPM per K away from the calibration temperature, times the per-unit deviation

// timing laws
export const tPurge = (vDeadMl, qLpm) => Math.ceil(Math.max(3 * vDeadMl / (qLpm * 1000 / 60), SPEC.control.purgeFloor));
export const tPulse = (purge) => Math.ceil(Math.max(purge + SPEC.control.pulseMargin, SPEC.control.pulseFloor));
