import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';

const scene = 'hot-reload-light-shader.tscn';
const mesh = 'Box.tres';
const shader = 'weave.gdshader';

function fixture(file) {
  const folder = join(REPO_ROOT, 'scenes/fixtures/hot-reload-light-shader');
  return readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n');
}

export function writeCullPlan(destination) {
  const project = join(destination, 'project');
  mkdirSync(destination);
  mkdirSync(project);
  const box = '[gd_resource type="BoxMesh" format=3]\n\n[resource]\nsize = Vector3(1, 1, 1)\n';
  const weave = fixture(shader);
  const source = fixture(scene)
    .replace(
      '[sub_resource',
      '[ext_resource type="BoxMesh" path="res://Box.tres" id="2_box"]\n\n[sub_resource'
    )
    .replace('[sub_resource type="BoxMesh" id="Box"]\nmaterial = SubResource("Material_cloth")\n\n', '')
    .replaceAll(
      'mesh = SubResource("Box")',
      'mesh = ExtResource("2_box")\nmaterial_override = SubResource("Material_cloth")'
    );
  const start = source.indexOf('[node name="Left"');
  const end = source.indexOf('[node name="Right"');
  if (start < 0 || end <= start) throw new Error('Expected Left and Right mesh instances');
  const child = (...properties) =>
    source.slice(start, end).replace('parent="."]', ['parent="Pivot"]', ...properties].join('\n'));
  const pivot = (origin) =>
    source.slice(0, start) +
    '[node name="Pivot" type="Node3D" parent="."]\n' +
    'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ' +
    origin +
    ')\n\n';
  const rest = source.slice(end);
  writeFileSync(join(project, scene), pivot('0, 0, 0') + child() + rest);
  writeFileSync(join(project, mesh), box);
  writeFileSync(join(project, shader), weave);
  writeFileSync(join(project, 'project.godot'), fixture('project.godot'));

  const edits = [];
  function save(label, file, contents) {
    const from = contents === undefined ? 'project/' + file : label + extname(file);
    if (contents !== undefined) writeFileSync(join(destination, from), contents);
    edits.push({ label, file, from });
  }

  const moved = pivot('-1.25, 0, 0.5');
  const detached = 'top_level = true';
  const outside = 'custom_aabb = AABB(100, 0, 0, 1, 1, 1)';
  save('move-parent', scene, moved + child() + rest);
  save('detach-transform', scene, moved + child(detached) + rest);
  save('move-bounds', scene, moved + child(detached, outside) + rest);
  save('grow-margin', scene, moved + child(detached, 'extra_cull_margin = 110.0', outside) + rest);
  save('new-mesh', mesh, box.replace('1, 1, 1', '0.45, 0.8, 1.1'));
  save('shader', shader, weave.replace('0.2, 0.55, 0.85', '0.9, 0.08, 0.15'));
  save('remove-child', scene, moved + rest);
  save('restore-child', scene);
  save('restore-mesh', mesh);
  save('restore-shader', shader);
  const manifest = join(destination, 'plan.json');
  writeFileSync(manifest, JSON.stringify({ project: 'project', scene, edits }, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/perf/cullPlan.mjs <new directory>');
  writeCullPlan(process.argv[2]);
}
