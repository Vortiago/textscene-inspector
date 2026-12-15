import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT } from '../repoRoot.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { volume: { type: 'boolean' }, fields: { type: 'string' } },
});
const [destination] = positionals;
const fields = Number(values.fields ?? 3);
if (
  !destination ||
  positionals.length !== 1 ||
  !Number.isSafeInteger(fields) ||
  fields < 1 ||
  fields > 16 ||
  (values.fields && values.volume)
)
  throw new Error('Usage: node scripts/perf/jobPlan.mjs <new folder> [--fields 1..16 | --volume]');

const fixtures = join(REPO_ROOT, 'scenes/fixtures');
const project = join(destination, 'project');
mkdirSync(destination);
mkdirSync(join(project, 'textures'), { recursive: true });
writeFileSync(join(project, 'project.godot'), 'config_version=5\n');
const target = values.volume ? 'textures/fog-density-noise.tres' : 'textures/noise-texture-2d.tres';

function noise(seed, size) {
  return `[gd_resource type="NoiseTexture${values.volume ? '3D' : '2D'}" format=3]

[sub_resource type="FastNoiseLite" id="Field"]
seed = ${seed}
frequency = 0.05

[resource]
width = ${size}
height = ${size}
${values.volume ? 'depth = ' + size + '\n' : ''}noise = SubResource("Field")
`;
}

function mixedScene() {
  const atlas = readFileSync(join(fixtures, 'unit-canvas-shader-tile-runtime-atlas.tscn'), 'utf8');
  copyFileSync(join(fixtures, 'textures/sprite2d-marker.png'), join(project, 'textures/sprite2d-marker.png'));
  const references = [];
  const sprites = [];
  for (let index = 0; index <= fields; index++) {
    const size = index === 0 ? 128 : 512;
    const path = index === 1 ? target : `textures/field-${index}.tres`;
    writeFileSync(join(project, path), noise(100 + index, size));
    references.push(`[ext_resource type="Texture2D" path="res://${path}" id="noise_${index}"]`);
    const scale = 140 / size;
    sprites.push(`[node name="Field${index}" type="Sprite2D" parent="."]
position = Vector2(${180 + (index % 6) * 155}, ${315 + Math.floor(index / 6) * 145})
scale = Vector2(${scale}, ${scale})
texture = ExtResource("noise_${index}")`);
  }
  return (
    atlas.replace('[gd_scene format=3]', '[gd_scene format=3]\n\n' + references.join('\n')) +
    '\n' +
    sprites.join('\n\n') +
    '\n'
  );
}

const scene = 'jobs.tscn';
if (values.volume) {
  copyFileSync(join(fixtures, 'unit-fog-volume-density-noise-tres.tscn'), join(project, scene));
  writeFileSync(join(project, target), noise(101, 32));
} else writeFileSync(join(project, scene), mixedScene());
for (const seed of [1021, 1022, 1023, 1024]) {
  const size = values.volume ? (seed === 1021 ? 32 : 64) : 768;
  writeFileSync(join(destination, seed + '.tres'), noise(seed, size));
}
const plan = {
  project: 'project',
  scene,
  edits: [
    { label: 'single', file: target, from: '1021.tres' },
    {
      label: 'burst',
      file: target,
      before: [
        { from: '1022.tres', waitMs: 100 },
        { from: '1023.tres', waitMs: 40 },
      ],
      from: '1024.tres',
    },
  ],
};
writeFileSync(join(destination, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
