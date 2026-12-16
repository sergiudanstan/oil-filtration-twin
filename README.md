# Frying-oil filtration unit (concept) - digital twin

**Live demo: https://sergiudanstan.github.io/oil-filtration-twin/**

A browser digital twin (three.js, no build step) of a central frying-oil filtration unit for a three-kettle fryer line, with an inline
oil-quality sensor on a dedicated sampling branch. It is a generic concept for exploring the control logic; dimensions, numbers and
thresholds are illustrative and it is not a real product.

## What you can try

Pick a scenario at the top, press Play (space) or drag the time slider. Camera presets: overview, kettles, filtration unit, sensor branch, sample skid, kettle rear, top.

| Scenario | What happens |
|---|---|
| Normal day | Cook-cycle counter starts filtration (drain, filter, return), then a post-filter sample per kettle. One kettle exceeds the 24 % TPM limit: discard, refill, new sample. End-of-shift air purge. |
| Torn filter pad | A torn pad shows as turbidity on the post-filter sample; filtration stops until the pad is replaced. |
| Boil-out | Caustic boil-out with a cleaning pulse through the sensor branch; residual water in the fresh oil invalidates the TPM reading until it has dehydrated. |
| Tallow cold start | Cold-fat lockout only for the solid-fat profile; liquid oils are never locked out. |
| Sensor fouling | Fouling index rises, turbidity reads low, service request; a cleaning pulse resets it. |
| Operator skips the purge | The stale result of the previous kettle is rejected by the sequence/acknowledge handshake. |

The HMI dock shows kettle cards, a live TPM trend, the sensor register image and the event / HACCP log. The P&ID is generated from the same pipe graph as the 3D machine.

## Design rules the layout must keep (checked by `npm test`)

1. The sensor sits on a dedicated sampling branch, never in a drain or return line.
2. There is no pump-discharge-to-suction recirculation past the sensor.
3. Flow through the sensor is vertical and upward.

## Run and test

```bash
npm ci --ignore-scripts     # test tooling only
npm test                    # sanitization gate + deterministic checks for every scenario
npm run test:perturb        # each perturbation (e.g. purge hold-off skipped) and the gate mutant must make the suite fail
npm run test:smoke          # headless Chrome: loads the page, runs and scrubs every scenario
npm run serve               # http://127.0.0.1:8771/index.html
```

The simulation is deterministic and seeded, with a 1 s tick: plant (kettles, sump, filter, valve graph), sensor firmware model, a PLC supervisor and a machine sequencer.
Frying load is accelerated so a service day fits into one run.

## Credits and limits

3D parts from the FabKit asset kits (CC BY 4.0, https://fabkit.dev), listed in `THIRD_PARTY_NOTICES.md` and `assets/components/SOURCES.json`; three.js (MIT).
The fryer kettles, pipes, sump, skid and the sensor envelope are original to this project; the sensor model shows only its outer housing.
MIT licence for the code.
