import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';

const scene = 'perf-proximity-depth.tscn';

function sourceOf(name) {
  return readFileSync(join(REPO_ROOT, 'scenes/fixtures/msaa-3d', name), 'utf8').replaceAll('\r\n', '\n');
}

export function writeProximityPlan(destination) {
  const project = join(destination, 'project');
  mkdirSync(destination);
  mkdirSync(project);
  const source = sourceOf(scene);
  writeFileSync(join(project, scene), source);
  writeFileSync(
    join(project, 'project.godot'),
    sourceOf('project.godot').replace('unit-msaa-3d.tscn', scene)
  );

  const move = source.replace('-1.45, -0.25, 0)', '-0.6, 0.1, 0.3)');
  const remote = move.replace('visible = false', 'visible = true');
  const offset = remote
    .replace('vec2(0.5)', 'SCREEN_UV + vec2(0.3, 0.15)')
    .replace('wall * 80.0', 'wall * 25.0');
  const local = offset.replace('visible = true', 'visible = false');
  const scale = local.replace('billboard_keep_scale = true', 'billboard_keep_scale = false');
  const plain = scale.replaceAll('proximity_fade_enabled = true', 'proximity_fade_enabled = false');

  const edits = Object.entries({ move, remote, offset, local, scale, plain }).map(([label, contents]) => {
    const from = label + '.tscn';
    writeFileSync(join(destination, from), contents);
    return { label, file: scene, from };
  });
  edits.push({ label: 'restore', file: scene, from: 'project/' + scene });
  const manifest = join(destination, 'plan.json');
  writeFileSync(manifest, JSON.stringify({ project: 'project', scene, edits }, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3)
    throw new Error('Usage: node scripts/perf/proximityPlan.mjs <new directory>');
  writeProximityPlan(process.argv[2]);
}
