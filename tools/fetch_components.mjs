// Downloads the FabKit asset kits this machine uses (GLB, Y-up, Draco) into assets/components/raw/ and writes
// assets/components/SOURCES.json (licence + attribution copied from the FabKit catalogue; CC BY 4.0, https://fabkit.dev).
// Usage: node tools/fetch_components.mjs
import { mkdirSync, writeFileSync, existsSync } from "node:fs";

const BASE = "https://fabkit.dev/";
const HF = "https://huggingface.co/datasets/alaaeldakrory/fabkit/resolve/main/";
// [kit id, preset]
export const KITS = [
  ["kit_coolant_pump", "default"],            // P1 main filtration pump, P2 sample pump
  ["kit_extraction_filter_cassette", "small"],// pad filter cassette
  ["kit_hydraulic_filter", "default"],        // suction strainer / crumb basket
  ["kit_butterfly_valve_wafer", "small"],     // drain and return valves
  ["kit_solenoid_valve_2way_brass", "small"], // sample pickup / return valves, polish, fresh, waste, air
  ["kit_check_valve_inline", "default"],
  ["kit_valve", "default"],                   // manual isolation
  ["kit_inline_flow_meter", "default"],       // FI on the sample line
  ["kit_heater_band", "small"],               // trace heating on the sample branch (tallow)
  ["kit_pressure_tank", "small"],             // fresh-oil tank
  ["kit_tank_sight_glass_gauge", "default"],
  ["kit_tank_filler_breather_cap", "small"],
  ["kit_ultrasonic_level_sensor", "default"],
  ["kit_hmi_panel", "small"],
  ["kit_plc_rack", "default"],
  ["kit_contactor_motor_starter", "default"],
  ["kit_sheet_metal_enclosure", "default"],   // control cabinet
  ["kit_levelling_foot", "default"],
  ["kit_castor", "default"],
];
export async function get(url, file) {
  if (existsSync(file)) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const out = new URL("../assets/components/", import.meta.url);
  const raw = new URL("raw/", out);
  mkdirSync(raw, { recursive: true });
  const cat = await (await fetch(BASE + "data/catalog.json")).json();
  const sources = [];
  for (const [id, preset] of KITS) {
    const fam = cat.families.find((f) => f.id === id);
    const p = fam?.presets.find((x) => x.id === preset);
    if (!p) throw new Error(`not in the FabKit asset catalogue: ${id} ${preset}`);
    const name = `${id}_${preset}`;
    await get(HF + p.glb, new URL(`${name}.glb`, raw));
    sources.push({ file: `${name}.glb`, title: fam.name, variant: preset, dimensions_m: p.dimensions_m, licence: fam.licence, attribution: fam.attribution, url: `${BASE}asset?id=${id}` });
    console.log("ok", name);
  }
  writeFileSync(new URL("SOURCES.json", out), JSON.stringify(sources, null, 2) + "\n");
}
