// Scenario scripts. Each is a generator driven by the sequencer in sim.js (one yield = one 1 s tick). Frying load is accelerated:
// 1 simulated second of frying stands for about a minute of service, so a service day fits into a scrubbable run.
const base = { T: 175, tpm: 10, ntu: 30, L: 20, cf: 0, w: 0, cooks: 0, frying: true, heat: true };
const kets = (a, b, c) => [{ ...base, ...a }, { ...base, ...b }, { ...base, ...c, T: c.T ?? 170 }];

export const SCENARIOS = {
  normal: { title: "Normal day", seed: 11, maxT: 3000, tail: 25,
    desc: "Three kettles frying. The machine's own cook-cycle counter starts filtration (K2, then K1, then K3). After each filtration the sample branch is switched to that kettle: purge hold-off, sampling pulse, stability latch, ACK = SEQ. K1 is over the 24 % limit: discard request, operator drains to waste and refills, a new sample shows fresh oil. End of shift: air purge of the branch.",
    kettles: kets({ tpm: 29.5, cooks: 9, ntu: 80 }, { tpm: 11.0, cooks: 11, ntu: 90 }, { tpm: 17.0, cooks: 6, ntu: 70 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0 },
    *script(c) {
      const LIM = 12, done = new Set(), next = () => c.W.kettles.filter((k) => k.cooks >= LIM && !done.has(k.id)).sort((a, b) => b.cooks - a.cooks)[0];
      while (done.size < 3) {
        yield* c.until(() => next(), 1500); const k = next();
        c.ev("info", `K${k.id}: ${k.cooks} cook cycles reached (limit ${LIM}), filtration cycle starts`);
        const res = yield* c.cycle(k.id); done.add(k.id);
        if (res?.discard) { yield* c.discardAndRefill(k.id); yield* c.sample(k.id, { request: true }); }
      }
      yield* c.airPurge(3);
    } },

  torn: { title: "Torn filter pad", seed: 21, maxT: 3000, tail: 25,
    desc: "The pad tears during the filtration of K2. The post-filter sample of K2 shows the turbidity breach (TORN_FILTER), the PLC stops filtration, the operator replaces the pad, K2 is filtered again and the next sample is clean.",
    kettles: kets({ tpm: 14, cooks: 12, ntu: 90 }, { tpm: 12, cooks: 11, ntu: 110 }, { tpm: 16, cooks: 4, ntu: 60 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0 },
    *script(c) {
      yield* c.wait(5); yield* c.cycle(1);
      yield* c.wait(10);
      let res = yield* c.cycle(2, { beforePolish: () => { c.W.filter.torn = true; c.ev("warn", "filter pad tears during the polish step of K2 (scenario event)"); } });
      if (res?.torn) { c.W.filterLock = true; yield* c.wait(60); c.W.filter.torn = false; c.W.filterLock = false; c.ev("info", "operator replaces the filter pad; filtration released"); yield* c.wait(5);
        res = yield* c.cycle(2); c.ev("info", `K2 re-filtered: ${res?.torn ? "still breach" : "no breach, oil clean"}`); }
      yield* c.wait(10); yield* c.cycle(3);
    } },

  boilout: { title: "Boil-out / CIP", seed: 31, maxT: 3400, tail: 25,
    desc: "K2 is filtered and sampled, then discarded and boiled out with caustic. A CIP pulse runs caustic through the sample branch (CIP_DETECTED, MEDIUM_CLASS 4). After the refill the residual water in the oil sets WATER_IN_OIL: the biased TPM is not used for a discard decision. The flag clears after the kettle has dehydrated the oil.",
    kettles: kets({ tpm: 12, cooks: 2, ntu: 80 }, { tpm: 19, cooks: 12, ntu: 100 }, { tpm: 15, cooks: 3, ntu: 60 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0 },
    *script(c) {
      yield* c.wait(10); yield* c.cycle(2); yield* c.wait(20);
      yield* c.boilout(2, { refillWater: 0.9 });
      yield* c.wait(5); yield* c.sample(2, { request: true });
      c.K(2).heat = true; c.ev("info", "heater on: the kettle dehydrates the oil (T > 105 C)");
      yield* c.until(() => c.K(2).w < 0.03 && c.K(2).T > 168, 2500); yield* c.wait(20);
      yield* c.sample(2, { request: true });
    } },

  tallow: { title: "Tallow cold start", seed: 41, maxT: 3000, tail: 25,
    desc: "Cold morning, empty sample branch. K1 (sunflower, 60 C, heater off) is sampled and is not locked out. K3 (beef tallow, 30 C) is locked out: solid-fat profile, pipe filled, kettle below 60 C. The lockout inhibits only the sample branch. When the kettle reaches 60 C it releases by itself and the sample runs.",
    kettles: kets({ T: 60, tpm: 9, cooks: 0, ntu: 40, heat: false }, { tpm: 12, cooks: 0, ntu: 60 }, { T: 30, tpm: 18, cooks: 0, ntu: 50 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0 },
    *script(c) {
      yield* c.wait(20); yield* c.sample(1, { request: true });
      yield* c.wait(30); yield* c.sample(3, { request: true });
    } },

  fouling: { title: "Sensor fouling", seed: 51, maxT: 3400, tail: 25, foulRate: 0.08,
    desc: "Varnish builds on the sensor window: FOULING_INDEX rises, the turbidity reads low, FOULING is set and the PLC raises a service request. A caustic CIP pulse during the K2 boil-out cleans the probe and the flag clears.",
    kettles: kets({ tpm: 15, cooks: 12, ntu: 90 }, { tpm: 17, cooks: 11, ntu: 100 }, { tpm: 12, cooks: 2, ntu: 60 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0, fouling: 9.5 },
    *script(c) {
      yield* c.wait(5); yield* c.cycle(1); yield* c.wait(10); yield* c.cycle(2);
      c.ev("warn", "service request: clean the oil sensor window (next boil-out CIP)");
      yield* c.boilout(2, { refillWater: 0 });
      c.K(2).heat = true; yield* c.until(() => c.K(2).T > 168, 2500); yield* c.wait(20); yield* c.sample(2, { request: true });
    } },

  skip: { title: "Operator skips the purge", seed: 61, maxT: 3000, tail: 25,
    desc: "After a normal K2 cycle the operator forces the PLC past PURGE_HOLDOFF on a K1 sample (HMI override). The sensor still shows the old K2 latch for one more bus cycle: it is rejected because ACK != SEQ. The sensor then runs its own purge and the PLC accepts the K1 result only after a fresh latch for the acknowledged sequence.",
    kettles: kets({ tpm: 20, cooks: 3, ntu: 80 }, { tpm: 9, cooks: 12, ntu: 90 }, { tpm: 14, cooks: 3, ntu: 60 }), branch: { fill: 0, T: 25, tpm: 0, ntu: 0, profile: 0 },
    *script(c) {
      yield* c.wait(5); yield* c.cycle(2); yield* c.wait(10);
      yield* c.sample(1, { request: true, skip: true });
      yield* c.wait(10); yield* c.sample(1, { request: true });
    } },
};
export const SCENARIO_IDS = Object.keys(SCENARIOS);
