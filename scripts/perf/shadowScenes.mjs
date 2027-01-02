import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';

function firstRooms(scene) {
  let rooms = 0;
  const cut = scene.replace(/^\[node .* parent="Rooms"[^\n]*\n[^[]*/gm, (node) =>
    ++rooms <= 64 ? node : ''
  );
  if (rooms !== 1024) throw new Error(`Expected 1024 rooms in the LOD demo, found ${rooms}`);
  // light_3d.h:173-175
  if (!cut.includes('sky_mode = 2')) throw new Error("Expected the demo's sky-only sun");
  return cut.replace('sky_mode = 2', 'sky_mode = 0');
}

function separateMeshes(scene) {
  const box = scene.match(/^\[sub_resource type="BoxMesh" id="BoxMesh_bar"\][^[]*/m)?.[0];
  if (!box) throw new Error('Missing split shadow bar mesh');
  const copies = [];
  const result = scene.replaceAll('mesh = SubResource("BoxMesh_bar")', (line) => {
    const name = 'BoxMesh_bar' + copies.length;
    // Distinct tessellations keep the same outline even when the host shares equal primitive meshes.
    copies.push(box.replace('BoxMesh_bar', name).trimEnd() + `\nsubdivide_width = ${copies.length}\n\n`);
    return line.replace('BoxMesh_bar', name);
  });
  if (copies.length !== 11) throw new Error(`Expected 11 bars, found ${copies.length}`);
  return result.replace(box, copies.join(''));
}

function shadedBars(scene, shader) {
  const resource = `[sub_resource type="Shader" id="Shader_cast"]
code = "shader_type spatial;
${shader}"

[sub_resource type="ShaderMaterial" id="Material_cast"]
shader = SubResource("Shader_cast")

`;
  let index = 0;
  // The first half share the translated variant. The remaining bars draw with plain depth.
  return scene
    .replace('[node ', resource + '[node ')
    .replaceAll('mesh = SubResource("BoxMesh_bar")', (line) =>
      index++ < 6 ? line + '\nmaterial_override = SubResource("Material_cast")' : line
    );
}

function positional(scene, type, settings) {
  const start = scene.indexOf('[node name="Sun" type="DirectionalLight3D"');
  if (start < 0) throw new Error('Missing the bars’ directional light');
  return (
    scene.slice(0, start) +
    `[node name="Sun" type="DirectionalLight3D" parent="."]
visible = false

[node name="Light" type="${type}" parent="."]
transform = Transform3D(1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 2.5, 0)
light_energy = 4.0
shadow_enabled = true
${settings}
`
  );
}

export function writeShadowScenes(destination, root = join(REPO_ROOT, 'scenes')) {
  const demo = join(root, 'demos/3d/occlusion_culling_mesh_lod');
  const rooms = firstRooms(readFileSync(join(demo, 'node_3d.tscn'), 'utf8'));
  const bars = readFileSync(join(root, 'fixtures/unit-spatial-shader-lit-sun-shadow.tscn'), 'utf8');
  const unique = separateMeshes(bars);
  mkdirSync(destination);
  cpSync(demo, destination, { recursive: true });
  writeFileSync(join(destination, 'node_3d.tscn'), rooms);
  writeFileSync(join(destination, 'unique.tscn'), unique);
  const scissor = shadedBars(bars, 'void fragment() { ALPHA = UV.x; ALPHA_SCISSOR_THRESHOLD = 0.35; }');
  const displaced = shadedBars(bars, 'void vertex() { VERTEX.y += 0.15 * MODEL_MATRIX[3].x; }');
  writeFileSync(join(destination, 'scissor.tscn'), scissor);
  writeFileSync(join(destination, 'vertex.tscn'), displaced);
  writeFileSync(join(destination, 'spot.tscn'), positional(bars, 'SpotLight3D', 'spot_range = 6.0'));
  writeFileSync(
    join(destination, 'area.tscn'),
    positional(bars, 'AreaLight3D', 'area_range = 6.0\narea_size = Vector2(2, 1)')
  );
  for (const [name, mode] of [
    ['cube', 1],
    ['halves', 0],
  ]) {
    const scene = positional(displaced, 'OmniLight3D', `omni_range = 6.0\nomni_shadow_mode = ${mode}`);
    writeFileSync(join(destination, name + '.tscn'), scene);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeShadowScenes(process.argv[2]);
}
