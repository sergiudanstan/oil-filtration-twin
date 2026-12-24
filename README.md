# Frying-oil filtration unit (concept) - digital twin

[![CI](https://github.com/sergiudanstan/oil-filtration-twin/actions/workflows/ci.yml/badge.svg)](https://github.com/sergiudanstan/oil-filtration-twin/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/sergiudanstan/oil-filtration-twin)](https://github.com/sergiudanstan/oil-filtration-twin/releases) [![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Open the live digital twin](https://sergiudanstan.github.io/oil-filtration-twin/)** · [Scenarios](#what-you-can-try) · [Architecture](#architecture) · [Development and tests](#run-and-test) · [Releases](https://github.com/sergiudanstan/oil-filtration-twin/releases)

A browser digital twin (three.js, no build step) of a central frying-oil filtration unit for a three-kettle fryer line, with an inline
oil-quality sensor on a dedicated sampling branch. It is a generic concept for exploring the control logic; dimensions, numbers and
thresholds are illustrative and it is not a real product.

> **Simulation only.** This project does not connect to or control equipment. The oil readings, thresholds, simulated cleaning cycles, event log and geometry are examples for exploring a virtual process. Passing tests is not evidence of sensor accuracy, filtration performance, food safety, regulatory compliance, or industrial commissioning. Do not use the generated values to decide whether real oil is safe or to operate a real machine.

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

## Architecture

```mermaid
flowchart LR
    A[Seeded scenario] --> B[Plant simulation and sequence]
    B --> C[Virtual sensor]
    C --> D[Virtual supervisor]
    D --> B
    B --> E[Simulation frames and event log]
    E --> F[Browser HMI and playback]
    E --> G[Three.js rendering and P&ID]
```

| Area | Source | Role |
|---|---|---|
| Scenario definitions | `js/scenarios.js` | Six repeatable demonstration scripts |
| Model and virtual supervisor | `js/sim.js`, `js/sensor.js`, `js/plc.js` | Purely simulated plant, sensor and supervisory state |
| Layout and presentation | `js/model.js`, `js/layout.js`, `js/iso.js`, `js/app.js` | Shared pipe graph, 3D views, diagram and HMI |
| Browser runtime | `index.html`, `css/`, `assets/`, `vendor/three/` | Static assets; no backend or build step |
| Verification | `tests/` | Sanitization, deterministic assertions, deliberate perturbations and browser smoke test |

## Run and test

Requirements for test tooling: Node.js 24 and npm. The browser demo loads bundled JavaScript and display models from its own origin; a local development server does not require an external service. The browser smoke test requires Google Chrome.

```bash
npm ci --ignore-scripts     # test tooling only
npm test                    # sanitization gate + deterministic checks for every scenario
npm run test:perturb        # each perturbation (e.g. purge hold-off skipped) and the gate mutant must make the suite fail
npm run test:smoke          # headless Chrome: loads the page, runs and scrubs every scenario
npm run serve               # http://127.0.0.1:8771/index.html
npm audit --audit-level=high # check tooling dependency advisories
```

The simulation is deterministic and seeded, with a 1 s tick: plant (kettles, sump, filter, valve graph), sensor firmware model, a PLC supervisor and a machine sequencer.
Frying load is accelerated so a service day fits into one run.

The sanitization gate checks the published source and display-model data for forbidden internal content. Deterministic tests check the six simulations; deliberate perturbations check that the tests reject selected flawed model behavior. The smoke test exercises the page, scenario playback, P&ID, camera presets and register views in a headless browser. None of these checks validates real equipment.

## Credits and limits

3D parts from the FabKit asset kits (CC BY 4.0, https://fabkit.dev), listed in `THIRD_PARTY_NOTICES.md` and `assets/components/SOURCES.json`; three.js (MIT).
The fryer kettles, pipes, sump, skid and the sensor envelope are original to this project; the sensor model shows only its outer housing.
MIT licence for the code.
