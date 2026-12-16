// JavaScript supervisor for the oil sensor, written as an IEC 61131-3 style function block (one scan per call). PLC states: 0 IDLE, 1 PURGE_HOLDOFF, 2 SAMPLING, 3 RESULT, 4 LOCKED_OUT, 5 FAULT.
// Additions that are not in the ST block, marked HMI/diagnostic: xSkipHoldoff (operator override used by the `skip` scenario) and
// xStaleLatchRejected (diagnostic output when a latch with the wrong ACK was seen and refused).
import { SPEC as C } from "./spec.js";
import { TORN_NTU_THRESHOLD } from "./model.js";

export const PLC_STATES = ["IDLE", "PURGE_HOLDOFF", "SAMPLING", "RESULT", "LOCKED_OUT", "FAULT"];
class TON { constructor() { this.et = 0; this.q = false; } update(IN, pt, dt) { if (IN) { this.et = Math.min(this.et + dt, pt); this.q = this.et >= pt; } else { this.et = 0; this.q = false; } return this.q; } }
class RTRIG { constructor() { this.m = false; this.q = false; } update(clk) { this.q = clk && !this.m; this.m = clk; return this.q; } }
const FL = C.FLAGS, bit = (w, n) => ((w >> FL[n]) & 1) === 1;

export class FBSupervisor {
  constructor({ perturb = null } = {}) {
    this.perturb = perturb;
    this.rtValve = new RTRIG(); this.rtSample = new RTRIG(); this.rtRelease = new RTRIG(); this.rtCip = new RTRIG(); this.rtComm = new RTRIG();
    this.tonHoldoff = new TON(); this.tonPulse = new TON(); this.tonSampling = new TON(); this.tonLockout = new TON(); this.tonSlope = new TON();
    this.o = { uiValveSwitchSeq: 0, uiKettleIdOut: 1, uiModeCommand: 0, uiTpmLimitWrite: 0, uiTPurgeS: 0, uiTPulseS: 0, iPlcState: 0, xSampleBranchEnable: false, xPrimingInhibit: false,
      xLowSpeedPriming: false, xHotPrimingAllowed: false, xMeltSignature: false, xLockoutTimeoutAlarm: false, xResultValid: false, rTpmPct: 0, xDiscardRequest: false, xTornFilterAlarm: false,
      xNoResultAlarm: false, xPulseElapsed: false, xLimitMismatch: false, xCipEvent: false, xRewriteVolatile: false, xFault: false, xStaleLatchRejected: false };
    this.s = { xInitDone: false, xBypass: false, xSeqAcked: false, xSawLeft: false };
  }
  scan(i, dt = 1) {
    const o = this.o, s = this.s, pf = this.perturb;
    const rQMlS = i.rPumpFlowLpm * 1000 / 60;
    const rTPurge = rQMlS > 0 ? Math.max(3 * i.rVDeadMl / rQMlS, 30) : 3600, rTPulse = Math.max(rTPurge + 15, 45);
    o.uiTPurgeS = Math.ceil(Math.min(rTPurge, 65000)); o.uiTPulseS = Math.ceil(Math.min(rTPulse, 65000));
    const rTempC = i.iOilTempRaw * 0.1, rFill = i.uiFillRaw * 0.1; o.rTpmPct = i.uiTpmLatchedRaw * 0.01;
    o.uiTpmLimitWrite = Math.round(i.rTpmLimitPct * 10);
    o.xLimitMismatch = Math.abs(i.uiTpmLimitRegRaw * 0.1 - i.rTpmLimitPct) > 0.05;
    o.xMeltSignature = false;
    const xFilled = rFill >= i.rFilledLevel, xPartial = rFill >= i.rEmptyLevel && !xFilled, xEmpty = rFill < i.rEmptyLevel;
    // cold solid-fat lockout: profile-gated, KETTLE temperature against clear point + margin
    const xApplies = pf === "lockout" ? true : (i.uiOilProfileId === 3) || (i.uiOilProfileId === 2 && i.xLockoutAllProfiles);
    const rLockRefC = i.xKettleTempValid ? i.rKettleTempC : rTempC;
    const xCold = rLockRefC < i.rClearPointC + i.rMarginK;
    if (this.rtRelease.update(i.xManualRelease)) s.xBypass = true;
    if (!i.xEnable || !xCold) s.xBypass = false;
    const xSolid = (xApplies && xFilled && xCold) && !s.xBypass;
    o.xPrimingInhibit = xSolid;
    o.xLowSpeedPriming = xPartial && rTempC < i.rClearPointC + i.rMarginK;
    o.xHotPrimingAllowed = xEmpty && rTempC < i.rClearPointC + i.rMarginK;
    o.xCipEvent = this.rtCip.update(bit(i.wStatusFlags, "CIP_DETECTED"));
    o.xRewriteVolatile = this.rtComm.update(i.xCommOk);
    if (!i.xEnable) { o.iPlcState = 0; o.xResultValid = false; }
    else if (!i.xCommOk || i.uiSensorState === 7) { o.iPlcState = 5; o.xResultValid = false; }
    // handshake: switch or sample request -> KETTLE_ID, SEQ + 1, PURGE_HOLDOFF (restarts on a second switch)
    const xSwitchEvt = this.rtValve.update(i.xValveSwitched) | this.rtSample.update(i.xSampleRequest);
    const xForceSample = this.rtSample.q; let xRestart = false;
    if (xSwitchEvt && i.xEnable && i.xCommOk && o.iPlcState !== 5 && o.iPlcState !== 4) {
      o.uiKettleIdOut = i.uiKettleId; o.uiValveSwitchSeq = (o.uiValveSwitchSeq + 1) & 0xFFFF;
      s.xSeqAcked = false; s.xSawLeft = false; o.xResultValid = false; o.xDiscardRequest = false; o.xTornFilterAlarm = false; o.xNoResultAlarm = false; xRestart = true; o.iPlcState = 1; this.switchedNow = true;
    } else this.switchedNow = false;
    o.uiModeCommand = (i.xEndOfShift && rTempC > 100) ? 3 : xForceSample ? 2 : 0;
    this.tonHoldoff.update(o.iPlcState === 1 && !xRestart, o.uiTPurgeS, dt);
    this.tonPulse.update((o.iPlcState === 1 || o.iPlcState === 2) && !xRestart, o.uiTPulseS, dt);
    this.tonSampling.update(o.iPlcState === 2, i.rAerationTimeoutS, dt);
    this.tonLockout.update(o.iPlcState === 4, i.rLockoutTimeoutS, dt);
    o.xPulseElapsed = this.tonPulse.q; o.xLockoutTimeoutAlarm = this.tonLockout.q;
    // stale-latch guard: accept a latch only for the acked SEQ after STATE has left and re-entered STABLE_LATCHED
    o.xStaleLatchRejected = false;
    if (o.iPlcState === 1 || o.iPlcState === 2) {
      if (i.uiSeqAck === o.uiValveSwitchSeq) s.xSeqAcked = true;
      if (s.xSeqAcked && i.uiSensorState !== 4) s.xSawLeft = true;
      if ((o.iPlcState === 2 || i.xSkipHoldoff) && i.uiSensorState === 4 && bit(i.wStatusFlags, "LATCH_VALID") && i.uiSeqAck !== o.uiValveSwitchSeq) o.xStaleLatchRejected = true;
    }
    let xLatchOk = s.xSeqAcked && s.xSawLeft && i.uiSensorState === 4 && i.uiSeqAck === o.uiValveSwitchSeq;
    if (pf === "ack") xLatchOk = i.uiSensorState === 4;                   // perturbation: stale-latch guard removed
    switch (o.iPlcState) {
      case 0: o.xSampleBranchEnable = false; if (xSolid) o.iPlcState = 4; break;
      case 1: o.xSampleBranchEnable = !xSolid;
        if (xSolid) o.iPlcState = 4; else if (this.tonHoldoff.q || i.xSkipHoldoff) o.iPlcState = 2; break;          // xSkipHoldoff: HMI override (not in the ST block)
      case 2: o.xSampleBranchEnable = true;
        if (xSolid) o.iPlcState = 4;
        else if (xLatchOk) { o.xResultValid = true; o.iPlcState = 3; }
        else if (this.tonSampling.q) { o.xResultValid = false; o.xNoResultAlarm = true; o.iPlcState = 3; } break;
      case 3: o.xSampleBranchEnable = false;
        if (o.xResultValid) { o.xDiscardRequest = o.rTpmPct >= i.rTpmLimitPct;
          o.xTornFilterAlarm = i.xPostFilterSample && (bit(i.wStatusFlags, "TORN_FILTER") || i.uiNirNtu >= i.rTornFilterNtu); } break;
      case 4: o.xSampleBranchEnable = false; if (!xSolid) o.iPlcState = 0; break;
      case 5: o.xSampleBranchEnable = false; if (i.xEnable && i.xCommOk && i.uiSensorState !== 7) o.iPlcState = 0; break;
    }
    o.xFault = o.iPlcState === 5;
    return o;
  }
}
export const PLC_DEFAULTS = { rClearPointC: C.control.lockout.clearC, rMarginK: C.control.lockout.marginK, rLockoutTimeoutS: C.control.lockout.timeoutS,
  rTpmLimitPct: C.control.limitDefault, rTornFilterNtu: TORN_NTU_THRESHOLD, rEmptyLevel: C.control.lockout.empty, rFilledLevel: C.control.lockout.filled, rAerationTimeoutS: C.control.latch.aerationTimeout };
