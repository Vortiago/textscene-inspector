import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';
import { jobPlanOptions } from './jobPlanOptions.mjs';

const { destination, fields, size, pool, volume, tiles } = jobPlanOptions(process.argv.slice(2));
const fixtures = join(REPO_ROOT, 'scenes/fixtures');
const project = join(destination, 'project');
mkdirSync(destination);
mkdirSync(tiles ? project : join(project, 'textures'), { recursive: true });
writeFileSync(join(project, 'project.godot'), 'config_version=5\n');
const target = volume ? 'textures/fog-density-noise.tres' : 'textures/noise-texture-2d.tres';

function noise(seed, size) {
  return `[gd_resource type="NoiseTexture${volume ? '3D' : '2D'}" format=3]

[sub_resource type="FastNoiseLite" id="Field"]
seed = ${seed}
frequency = 0.05

[resource]
width = ${size}
height = ${size}
${volume ? 'depth = ' + size + '\n' : ''}noise = SubResource("Field")
`;
}

function atlasFixture() {
  return readFileSync(join(fixtures, 'unit-canvas-shader-tile-runtime-atlas.tscn'), 'utf8');
}

function mixedScene() {
  const atlas = atlasFixture();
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

function tilePlan(scene) {
  const atlas = atlasFixture();
  const cells = atlas.match(/^tile_map_data = .+$/m)[0];
  const shader = atlas.match(
    /\[sub_resource type="Shader" id="Shader_mix"\][\s\S]*?shader = SubResource\("Shader_mix"\)/
  )[0];
  const noise = `[sub_resource type="FastNoiseLite" id="FastNoiseLite_map"]
seed = 159
frequency = 0.029

[sub_resource type="NoiseTexture2D" id="NoiseTexture2D_tile"]
width = 1024
height = 1024
generate_mipmaps = false
noise = SubResource("FastNoiseLite_map")`;
  const source = (id) => `[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_${id}"]
texture = SubResource("NoiseTexture2D_tile")
texture_region_size = Vector2i(512, 512)
0:0/0 = 0
1:0/0 = 0
0:1/0 = 0
1:1/0 = 0

[sub_resource type="TileSet" id="TileSet_${id}"]
tile_size = Vector2i(512, 512)
sources/0 = SubResource("TileSetAtlasSource_${id}")`;
  const layer = (name, id, x) => `[node name="${name}" type="TileMapLayer" parent="."]
material = SubResource("ShaderMaterial_mix")
position = Vector2(${x}, 110)
scale = Vector2(0.375, 0.375)
${cells}
tile_set = SubResource("TileSet_${id}")
`;
  const parts = ['[gd_scene format=3]', shader, noise, source('file')];
  if (tiles === 2) parts.push(source('duplicate'));
  parts.push('[node name="Root" type="Node2D"]', layer('File', 'file', 72));
  if (tiles === 2) parts.push(layer('Twin', 'duplicate', 645));
  const opening = parts.join('\n\n') + '\n';
  writeFileSync(join(project, scene), opening);
  const move = opening.replace('72, 110', '162, 190');
  const seed = move.replace('seed = 159', 'seed = 8824');
  const shaded = seed.replace('1.0), 0.5)', '1.0), 0.29)');
  const layout = shaded.replace('512, 512', '450, 450');
  const back = shaded.replace('162, 190', '112, 216');
  return Object.entries({ move, seed, shader: shaded, layout, back }).map(([label, text]) => {
    const from = label + '.tscn';
    writeFileSync(join(destination, from), text);
    return { label, file: scene, from };
  });
}

function poolScene(first, shared = fields > 1) {
  const resources = [];
  const sprites = [];
  for (let i = 0; i < fields; i++) {
    resources.push(`[sub_resource type="FastNoiseLite" id="Noise${i}"]
seed = ${i === 0 ? first : (first === 7 ? 7 : 107) + i}
frequency = 0.004
fractal_type = 2

[sub_resource type="NoiseTexture2D" id="Texture${i}"]
width = ${size}
height = ${size}
seamless = true
noise = SubResource("Noise${i}")`);
  }
  for (let i = 0; i < fields + Number(shared); i++) {
    sprites.push(`[node name="Field${i}" type="Sprite2D" parent="."]
position = Vector2(${360 + (i % 3) * 216}, ${220 + Math.floor(i / 3) * 208})
scale = Vector2(${192 / size}, ${192 / size})
texture = SubResource("Texture${i % fields}")`);
  }
  return (
    ['[gd_scene format=3]', ...resources, '[node name="World" type="Node2D"]', ...sprites].join('\n\n') + '\n'
  );
}

function poolPlan(scene) {
  writeFileSync(join(project, scene), poolScene(7));
  writeFileSync(join(destination, 'warm.tscn'), poolScene(107));
  writeFileSync(join(destination, 'obsolete.tscn'), poolScene(207));
  writeFileSync(join(destination, 'latest.tscn'), poolScene(307));
  const edits = [
    { label: 'warm', file: scene, from: 'warm.tscn' },
    { label: 'burst', file: scene, before: [{ from: 'obsolete.tscn', waitMs: 150 }], from: 'latest.tscn' },
  ];
  if (fields > 1) {
    writeFileSync(join(destination, 'remove.tscn'), poolScene(307, false));
    edits.push({ label: 'remove', file: scene, from: 'remove.tscn' });
  }
  return edits;
}

function dependencyPlan(scene) {
  if (volume) {
    copyFileSync(join(fixtures, 'unit-fog-volume-density-noise-tres.tscn'), join(project, scene));
    writeFileSync(join(project, target), noise(101, 32));
  } else writeFileSync(join(project, scene), mixedScene());
  for (const seed of [1021, 1022, 1023, 1024]) {
    const size = volume ? (seed === 1021 ? 32 : 64) : 768;
    writeFileSync(join(destination, seed + '.tres'), noise(seed, size));
  }
  return [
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
  ];
}

const scene = tiles ? 'tiles.tscn' : 'jobs.tscn';
const edits = tiles ? tilePlan(scene) : pool ? poolPlan(scene) : dependencyPlan(scene);
const plan = { project: 'project', scene, edits };
writeFileSync(join(destination, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
