import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';

const fixtures = join(REPO_ROOT, 'scenes/fixtures');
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

function readerChanges(scene, text, reader, save) {
  const flat = reader
    .replace(/^uniform sampler2D normals .*$/m, '')
    .replace(/vec4 surface = textureLod\(.*?;/, 'vec4 surface = vec4(0.3, 0.8, 0.2, 0.0);');
  const disabled = text.replace('ssao_enabled = true', 'ssao_enabled = false');
  save('effect-only', shader, flat);
  save('no-readers', scene, disabled);
  save('shader-only', shader);
  save('roughness', scene, disabled.replace('roughness = 0.5', 'roughness = 1.0'));
  save('both', scene);
}

function historyChanges(effect, scene, text, save) {
  const reflection = effect === 'ssr';
  const moved = reflection
    ? text.replace('-0.3, 0.5, -0.6)', '0.55, 0.5, -0.6)')
    : text.replace('-0.5, 0.3, -0.5)', '0.55, 0.3, -0.5)');
  const colour = reflection ? 'Color(0.9, 0.2, 0.1, 1)' : 'Color(0.1, 0.9, 0.1, 1)';
  const recoloured = moved.replace(colour, 'Color(0.12, 0.25, 0.95, 1)');
  if (moved === text || recoloured === moved) throw new Error('Expected a movable, coloured box in ' + scene);
  save('move', scene, moved);
  save('recolour', scene, recoloured);
  save('restore', scene);
}

export function writePrepassPlan(destination, effect = 'ssao') {
  if (!['ssao', 'ssr', 'ssil'].includes(effect)) throw new Error('Unknown prepass effect ' + effect);
  const scene =
    effect === 'ssao' ? 'unit-environment-ssao-normals.tscn' : 'unit-environment-' + effect + '.tscn';
  const source = readFileSync(join(fixtures, scene), 'utf8').replaceAll('\r\n', '\n');
  const { text, reader } = effect === 'ssao' ? separateReader(source) : { text: source };
  const project = join(destination, 'project');
  mkdirSync(destination);
  mkdirSync(project);
  writeFileSync(join(project, scene), text);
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

  if (reader) {
    copyFileSync(join(fixtures, ribbon), join(project, ribbon));
    writeFileSync(join(project, shader), reader);
    readerChanges(scene, text, reader, save);
  } else {
    historyChanges(effect, scene, text, save);
  }

  const manifest = join(destination, 'plan.json');
  writeFileSync(manifest, JSON.stringify({ project: 'project', scene, edits }, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length < 3 || process.argv.length > 4)
    throw new Error('Usage: node scripts/perf/prepassPlan.mjs <new directory> [ssao|ssr|ssil]');
  writePrepassPlan(process.argv[2], process.argv[3]);
}
