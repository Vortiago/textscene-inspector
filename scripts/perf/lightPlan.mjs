import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hideSceneNode } from '../vscode/sceneText.mjs';

const scene = 'lights.tscn';
const receivers = `[gd_scene format=3]

[sub_resource type="Shader" id="Diffuse"]
code = "shader_type spatial;

void fragment() {
    ALBEDO = vec3(0.5, 0.65, 0.8);
}

void light() {
    DIFFUSE_LIGHT += LIGHT_COLOR * max(dot(NORMAL, LIGHT), 0.0) * ATTENUATION / PI;
}
"

[sub_resource type="ShaderMaterial" id="Paint"]
shader = SubResource("Diffuse")

[sub_resource type="SphereMesh" id="Ball"]
material = SubResource("Paint")

[sub_resource type="MultiMesh" id="Pair"]
transform_format = 1
instance_count = 2
mesh = SubResource("Ball")
buffer = PackedFloat32Array(1, 0, 0, -1.2, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0)

[node name="Balls" type="Node3D"]

[node name="Pair" type="MultiMeshInstance3D" parent="."]
multimesh = SubResource("Pair")

[node name="Single" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1.2, 0, 0)
layers = 2
mesh = SubResource("Ball")

[node name="Rig" type="Node3D" parent="."]
`;

function suns(count, mask = 1) {
  const key = `
[node name="Key" type="DirectionalLight3D" parent="Rig"]
transform = Transform3D(1, 0, 0, 0, 0.8, 0.6, 0, -0.6, 0.8, 0, 3, 0)
light_energy = 0.55
`;
  return (
    key +
    Array.from(
      { length: count - 1 },
      (_, index) => `
[node name="Fill${index + 1}" type="DirectionalLight3D" parent="Rig"]
transform = Transform3D(0.8, 0, -0.6, 0, 1, 0, 0.6, 0, 0.8, 0, 2, 0)
light_color = Color(1, 0.55, 0.2, 1)
light_energy = 0.22
light_cull_mask = ${mask}
`
    ).join('')
  );
}

function lamp(type, number, x, energy) {
  return `
[node name="Lamp${number}" type="${type}Light3D" parent="Rig"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 0.6, 1.6)
light_color = Color(0.3, 0.8, 1, 1)
light_energy = ${energy}
`;
}

// Keep the end of the first mask and the start of the next bright enough to see on separate balls.
function row(count) {
  return Array.from({ length: count }, (_, i) =>
    lamp('Omni', i + 1, ((i % 3) - 1) * 1.2, i < 31 ? 0.06 : 1.5)
  ).join('');
}

export function writeLightPlan(destination) {
  const project = join(destination, 'project');
  mkdirSync(destination);
  mkdirSync(project);
  writeFileSync(join(project, 'project.godot'), 'config_version=5\n');
  const key = suns(1);
  writeFileSync(join(project, scene), receivers + key);
  const omni = lamp('Omni', 1, -1.2, 2);
  const steps = {
    'second-sun': suns(2),
    'hide-sun': hideSceneNode(suns(2), 'Fill1'),
    'show-sun': suns(2),
    'mask-sun': suns(2, 2),
    'four-suns': suns(4, 2),
    'five-suns': suns(5, 2),
    'eight-suns': suns(8, 2),
    'one-sun': key,
    'no-sun': '',
    'restore-sun': key,
    'add-omni': key + omni,
    'hide-omni': key + hideSceneNode(omni, 'Lamp1'),
    'show-omni': key + omni,
    'move-omni': key + lamp('Omni', 1, 1.2, 2),
    'replace-with-spot': key + lamp('Spot', 1, 1.2, 2),
    'delete-spot': key,
    'omni-31': key + row(31),
    'omni-32': key + row(32),
    'omni-33': key + row(33),
    'hide-last': key + hideSceneNode(row(33), 'Lamp33'),
    'show-last': key + row(33),
    'back-to-32': key + row(32),
    restore: key,
  };
  for (const [label, lights] of Object.entries(steps)) {
    writeFileSync(join(destination, label + '.tscn'), receivers + lights);
  }

  function write(name, edits) {
    const manifest = join(destination, name);
    writeFileSync(manifest, JSON.stringify({ project: 'project', scene, edits }, null, 2) + '\n');
    return manifest;
  }

  // The renderer can compile a new program in the first round. All three rounds use the same scenes.
  const cycle = ['second-sun', 'one-sun', 'add-omni', 'omni-32', 'omni-33', 'back-to-32', 'restore'];
  const edit = (source, label) => ({ label, file: scene, from: source + '.tscn' });
  write(
    'rounds.json',
    [1, 2, 3].flatMap((round) => cycle.map((name) => edit(name, name + '-' + round)))
  );
  return write(
    'plan.json',
    Object.keys(steps).map((name) => edit(name, name))
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/perf/lightPlan.mjs <new directory>');
  writeLightPlan(process.argv[2]);
}
