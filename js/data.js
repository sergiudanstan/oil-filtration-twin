// Static text of the page: part info and about text. Illustrative concept, not a real product.
import { SPEC as C } from "./spec.js";
import { VALVES, PUMPS } from "./layout.js";

const K = (kit) => `FabKit asset kit ${kit} (CC BY 4.0, fabkit.dev)`;
export const PARTS = {
  K1: { title: "Kettle 1 - sunflower", text: "Fryer kettle, 20 L working volume (procedural model, not a FabKit part). OIL_PROFILE 0 SUNFLOWER. Drain, return, sample pickup and sample return each have their own port on the rear wall." },
  K2: { title: "Kettle 2 - rapeseed", text: "Fryer kettle, 20 L. OIL_PROFILE 1 RAPESEED (the sensor uses an illustrative oil table)." },
  K3: { title: "Kettle 3 - beef tallow", text: "Fryer kettle, 20 L. OIL_PROFILE 3 TALLOW: solid fat. The only profile that can trigger the cold-fat lockout (below the lockout temperature the sample branch stays closed)." },
  SUMP: { title: "T-101 sump", text: "Oil pan of the filtration unit, about 45 L. Receives the drained oil by gravity, feeds the main pump P-101 through the suction strainer. Level and sight glass on the front." },
  P1: { title: "P-101 main filtration pump", text: `Moves oil sump -> filter -> kettle, and sump -> waste. Never touches the sample branch. ${K("kit_coolant_pump")}.` },
  P2: { title: "P-201 sample pump", text: `Dedicated pump of the sample branch: takes oil from kettle k through its own pickup port, pushes it vertically up through the oil sensor and returns it to the same kettle through its own return port. PUMP_FLOW_LPM 15 L/min. ${K("kit_coolant_pump")}.` },
  F1: { title: "F-101 post-pump filter", text: `Filter housing between pump and return header. A torn pad shows as turbidity on the turbidity channel of the post-filter sample. ${K("kit_hydraulic_filter")}.` },
  ST1: { title: "ST-101 suction strainer", text: "Crumb strainer in the pump suction line (procedural)." },
  CV1: { title: "CV-101 check valve", text: `Pump discharge check valve. ${K("kit_check_valve_inline")}.` },
  FI201: { title: "FI-201 flow meter", text: `Flow in the sample branch (PUMP_FLOW_LPM is supplied by the PLC). ${K("kit_inline_flow_meter")}.` },
  SNS: { title: "AIT-201 inline oil-quality sensor (concept)", text: "Sensor on the dedicated sample branch, vertical spool with the flow going up. It reports a temperature-compensated TPM estimate, turbidity, a darkening index and oil temperature, and raises diagnostic flags. Only the outer housing is modelled here: spool with clamp ferrules, finned neck, isolator, head, rear cover and connector.",
    rows: [["Spool", `${C.spool.lengthMm} mm`], ["Interface", "generic register image (see Sensor registers)"], ["Status", "concept, illustrative numbers"]] },
  PLC: { title: "PLC-1 (control cabinet)", text: `Runs the machine sequence and FB_OilSensorSupervisor (ported 1:1 to js/plc.js). ${K("kit_plc_rack")}, ${K("kit_contactor_motor_starter")}, ${K("kit_sheet_metal_enclosure")}.` },
  HMI: { title: "HMI", text: `Operator panel on the front of the filtration unit; the HMI of this page is the dock below the 3D view. ${K("kit_hmi_panel")}.` },
  FU: { title: "FU filtration unit", text: "Central filtration cabinet on castors (assumed size 0.80 x 0.80 x 1.00 m): sump, pump, filter, valves, waste and fresh-oil connections. Side panels can be hidden." },
  SKID: { title: "Sample skid", text: "Wall-mounted frame behind kettle 2: sample pump, flow meter, oil sensor and heat-trace bands. The sample lines are DN15; the dead volume from each pickup valve to the sensor is computed from the pipe lengths." },
  FT: { title: "T-102 fresh-oil tank", text: `Fresh oil for top-up and refill (assumed pre-warmed). ${K("kit_pressure_tank")}.` },
  WT: { title: "T-103 waste drum", text: "Used oil from discard and boil-out (procedural)." },
  AIR: { title: "Compressed air", text: "End-of-shift air purge of the sample branch (MODE_COMMAND 3, only above 100 C): pushes the oil out of the sensor bore into the kettle." },
};
for (const v of VALVES) PARTS[v.id] = { title: `${v.tag} ${v.title}`, text: v.kind === "sample" ? "Sample-branch valve (2/2 brass solenoid, FabKit kit_solenoid_valve_2way_brass). Opens only while the PLC enables the sample branch." : v.kind === "main" ? "Main-loop valve of the filtration unit." : `${v.kind === "drain" ? "Drain" : "Return"} valve of the main loop (wafer butterfly valve, FabKit kit_butterfly_valve_wafer). Closed whenever the sample branch is open.` };
for (const p of PUMPS) PARTS[p.id] = PARTS[p.id];

export const ABOUT = `
<h3>What this is</h3>
<p><b>Frying-oil filtration unit (concept).</b> A browser digital twin of a central frying-oil filtration unit for a three-kettle fryer line, with an inline oil-quality sensor on a dedicated sampling branch. It is a generic concept for exploring the control logic, not a real product: dimensions, numbers and thresholds are illustrative.</p>
<h3>What you can try</h3>
<p>Six scenarios: a normal day, a torn filter pad, a boil-out, a cold tallow start, sensor fouling, and an operator who skips the purge. Each is a deterministic run that you can scrub. Watch the sampling handshake (sequence number, purge hold-off, stability latch, acknowledgement), the status flags and the HACCP log.</p>
<h3>Design rules shown</h3>
<p>The sensor sits on a dedicated sampling branch, never in a drain or return line. There is no pump-discharge-to-suction recirculation past the sensor. Flow through the sensor is vertical and upward. The Checks tab evaluates them from the layout.</p>
<h3>Credits</h3>
<p>3D parts: FabKit asset kits (CC BY 4.0, https://fabkit.dev), see THIRD_PARTY_NOTICES.md. three.js r181 (MIT). Fryer kettles, pipes, sump, skid and the sensor envelope are original to this project.</p>`;
