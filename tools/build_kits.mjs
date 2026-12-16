// Re-encodes the downloaded FabKit kits (Draco) as meshopt GLBs next to them, so the page needs no Draco decoder,
// and writes assets/components/kits.json with each kit's bounding box (Y-up, metres) and node names.
// Usage: node tools/build_kits.mjs   (after npm run components)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, meshopt, weld, getBounds } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import draco3d from "draco3dgltf";
import { KHRDracoMeshCompression } from "@gltf-transform/extensions";
import { readdirSync, writeFileSync } from "node:fs";

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder,
  "draco3d.decoder": await draco3d.createDecoderModule() });
const raw = new URL("../assets/components/raw/", import.meta.url), out = new URL("../assets/components/", import.meta.url);
const info = {};
for (const f of readdirSync(raw).filter((x) => x.endsWith(".glb")).sort()) {
  const doc = await io.read(new URL(f, raw).pathname);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  info[f.replace(".glb", "")] = { min: b.min.map((v) => +v.toFixed(4)), max: b.max.map((v) => +v.toFixed(4)), size: b.max.map((v, i) => +(v - b.min[i]).toFixed(4)),
    nodes: doc.getRoot().listNodes().length, tris: doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0) | 0 };
  doc.getRoot().listExtensionsUsed().filter((e) => e.extensionName === "KHR_draco_mesh_compression").forEach((e) => e.dispose());
  await doc.transform(dedup(), prune(), weld(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(new URL(f, out).pathname, doc);
  console.log(f, JSON.stringify(info[f.replace(".glb", "")].size), info[f.replace(".glb", "")].tris, "tris");
}
writeFileSync(new URL("kits.json", out), JSON.stringify(info, null, 1) + "\n");
