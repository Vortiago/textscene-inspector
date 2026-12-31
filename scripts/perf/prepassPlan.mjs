import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';

const scene = 'unit-environment-ssao-normals.tscn';
const ribbon = 'unit-mesh-instance-3d-skinned-ribbon.tscn';
const shader = 'reader.gdshader';

function separateReader(source) {
  const declaration = '[sub_resource type="Shader" id="Reader"]';
  const start = source.indexOf(declaration);
  const end = source.indexOf('[sub_resource type="ShaderMaterial"', start);
  const reader = source.slice(start, end).match(/^code = "([^"]+)"$/m)?.[1];
  if (start < 0 || end <= start || !reader) throw new Error('Expected an inline normal-roughness reader');
  const text = (source.slice(0, start) + source.slice(end))
    .replace(
      '[sub_resource',
      `[ext_resource type="Shader" path="res://${shader}" id="2_shader"]\n\n[sub_resource`
    )
    .replace('shader = SubResource("Reader")', 'shader = ExtResource("2_shader")');
  return { text, reader };
}

export function writePrepassPlan(destination) {
  const fixtures = join(REPO_ROOT, 'scenes/fixtures');
  const { text, reader } = separateReader(
    readFileSync(join(fixtures, scene), 'utf8').replaceAll('\r\n', '\n')
  );
  const project = join(destination, 'project');
  mkdirSync(destination);
  mkdirSync(project);
  writeFileSync(join(project, scene), text);
  copyFileSync(join(fixtures, ribbon), join(project, ribbon));
  writeFileSync(join(project, shader), reader);
  writeFileSync(
    join(project, 'project.godot'),
    `config_version=5\n[application]\nrun/main_scene="res://${scene}"\n`
  );

  const edits = [];
  function save(label, file, contents) {
    const from = contents === undefined ? 'project/' + file : label + extname(file);
    if (contents !== undefined) writeFileSync(join(destination, from), contents);
    edits.push({ label, file, from });
  }

  const flat = reader
    .replace(/^uniform sampler2D normals .*$/m, '')
    .replace(/vec4 surface = textureLod\(.*?;/, 'vec4 surface = vec4(0.3, 0.8, 0.2, 0.0);');
  const disabled = text.replace('ssao_enabled = true', 'ssao_enabled = false');
  save('effect-only', shader, flat);
  save('no-readers', scene, disabled);
  save('shader-only', shader);
  save('roughness', scene, disabled.replace('roughness = 0.5', 'roughness = 1.0'));
  save('both', scene);

  const manifest = join(destination, 'plan.json');
  writeFileSync(manifest, JSON.stringify({ project: 'project', scene, edits }, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/perf/prepassPlan.mjs <new directory>');
  writePrepassPlan(process.argv[2]);
}
