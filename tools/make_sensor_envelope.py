# /// script
# requires-python = ">=3.10"
# dependencies = ["trimesh", "numpy", "scipy"]
# ///
"""Builds assets/sensor/oil_sensor.glb: an envelope-only model of the inline oil-quality sensor (concept).
Only the outer housing is modelled with primitives: process spool with clamp ferrules, transition boss, finned neck, isolator with bolts,
head, rear cover and connector. Nothing inside the housing exists in this file. Units: metres, Z up, flow +Z, neck along +X."""
import pathlib, numpy as np, trimesh
from trimesh.creation import cylinder, box
from trimesh.transformations import rotation_matrix as rot, translation_matrix as tr

out = pathlib.Path(__file__).resolve().parent.parent / "assets/sensor"; out.mkdir(parents=True, exist_ok=True)
mm = 0.001
STEEL, PEEK, DARK, BRIGHT = [190, 195, 200, 255], [200, 170, 110, 255], [40, 42, 46, 255], [215, 218, 222, 255]
scene = trimesh.Scene()
def add(name, mesh, color):
    mesh.visual.face_colors = color; scene.add_geometry(mesh, node_name=name)
def cyl_z(r, z0, z1, x=0.0, y=0.0):
    m = cylinder(radius=r * mm, height=(z1 - z0) * mm, sections=48); m.apply_translation([x * mm, y * mm, (z0 + z1) / 2 * mm]); return m
def cyl_x(r, x0, x1, y=0.0, z=0.0):
    m = cylinder(radius=r * mm, height=(x1 - x0) * mm, sections=48); m.apply_transform(rot(np.pi / 2, [0, 1, 0])); m.apply_translation([(x0 + x1) / 2 * mm, y * mm, z * mm]); return m
def bx(x0, x1, y0, y1, z0, z1):
    m = box(extents=[(x1 - x0) * mm, (y1 - y0) * mm, (z1 - z0) * mm]); m.apply_translation([(x0 + x1) / 2 * mm, (y0 + y1) / 2 * mm, (z0 + z1) / 2 * mm]); return m
ZC = -26.5                                                     # neck axis height
# process spool: tube with clamp ferrules at both ends
add("spool", cyl_z(12, -70, 70), STEEL)
add("ferrule_in", cyl_z(17, -70, -52), BRIGHT); add("ferrule_out", cyl_z(17, 52, 70), BRIGHT)
add("transition_block", bx(10, 24, -17, 17, -52, -1), STEEL)
add("neck_core", cyl_x(10, 24, 97, 0, ZC), STEEL)
for i in range(9): add(f"neck_fin_{i}", bx(30 + i * 7, 32 + i * 7, -19, 19, -52, -1), STEEL)      # cooling fins
add("isolator", cyl_x(17, 91, 115, 0, ZC + 6.5), PEEK)
for n, (y, z) in enumerate([(-9.8, -32.6 + 3), (-9.8, -10.2 - 3), (9.8, -32.6 + 3), (9.8, -10.2 - 3)]): add(f"isolator_bolt_{n}", cyl_x(3, 94, 109, y, z), BRIGHT)
add("head", bx(109, 169, -28, 28, -48, 8), STEEL)
add("rear_cover", bx(163, 177, -28, 28, -48, 8), BRIGHT)
add("connector_body", cyl_x(8, 177, 192, 0, -20), DARK); add("connector_face", cyl_x(4.8, 190, 192, 0, -20), STEEL)
scene.export(out / "oil_sensor.glb")
b = scene.bounds * 1000
print("oil_sensor.glb", [round(v) for v in b[1] - b[0]], "mm envelope")
