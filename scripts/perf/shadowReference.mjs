import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderReference, runGodot } from '../godot-ref/run.mjs';

function transform(object) {
  const e = object.matrixWorld.elements;
  const values = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10], e[12], e[13], e[14]];
  return 'Transform3D(' + values.join(', ') + ')';
}

export function shadowScene({ camera, lens, view, light, objects }, mode) {
  const { x, y } = lens.frustumOffset;
  return `[gd_scene format=3]

[sub_resource type="BoxMesh" id="Box"]

[node name="Scene" type="Node3D"]

[node name="Camera" type="Camera3D" parent="."]
transform = ${transform(camera)}
current = true
projection = ${lens.projection}
fov = ${lens.fov}
size = ${lens.size}
frustum_offset = Vector2(${x}, ${y})
near = ${camera.near}
far = ${camera.far}

[node name="Sun" type="DirectionalLight3D" parent="."]
transform = ${transform(light)}
shadow_enabled = true
directional_shadow_mode = ${mode}
light_angular_distance = ${view.angle}

${objects
  .map(
    (mesh, i) => `[node name="Caster${i}" type="MeshInstance3D" parent="."]
transform = ${transform(mesh)}
mesh = SubResource("Box")
`
  )
  .join('\n')}`;
}

// Read one object at a time on the host driver.
function eachShadowCaster(directory, masks, splits, viewport) {
  const run = runGodot(
    [
      '--path',
      directory,
      '--rendering-method',
      'forward_plus',
      '--disable-vsync',
      '--script',
      'res://shadowSelection.gd',
    ],
    { display: true, onHostGpu: true }
  );
  const marker = 'shadow-casters ';
  const line = run.stdout.split('\n').find((s) => s.startsWith(marker));
  if (run.status !== 0 || !line) {
    throw new Error(
      'Godot caster selection failed: ' + (run.error?.message ?? (run.stderr || run.stdout).slice(-2048))
    );
  }
  const { counts, objects, method, adapter, version, size } = JSON.parse(line.slice(marker.length));
  if (method !== 'forward_plus' || size[0] !== viewport.size[0] || size[1] !== viewport.size[1]) {
    throw new Error('Caster selection needs the same Forward+ viewport as the reference');
  }
  if (
    !Array.isArray(counts) ||
    counts.length !== masks.length ||
    counts.some((n) => !Number.isInteger(n) || n < 0 || n > splits) ||
    objects !== viewport.shadow.objects ||
    counts.reduce((total, n) => total + n, 0) !== objects
  ) {
    throw new Error('Isolated caster counts must reproduce the full Godot shadow draw');
  }
  const differences = [];
  for (const [index, expected] of counts.entries()) {
    let actual = 0;
    for (let slots = masks[index]; slots; slots &= slots - 1) actual++;
    if (actual !== expected) differences.push({ index, expected, actual });
  }
  return { version, method, adapter, counts: counts.join(''), differences };
}

export async function checkShadowCounts(workload, results, width, height, eachCaster = false, draws) {
  const check = (record) => checkViews(workload, results, { width, height }, eachCaster, record);
  if (!draws) return check();
  const { withShadowDraws } = await import('./shadowDraws.mjs');
  return withShadowDraws(draws, check);
}

async function checkViews(workload, results, canvas, eachCaster, record) {
  const directory = await mkdtemp(join(tmpdir(), 'shadow-counts-'));
  try {
    const { width, height } = canvas;
    const project = `config_version=5
[display]
window/size/viewport_width=${width}
window/size/viewport_height=${height}
[rendering]
renderer/rendering_method="forward_plus"
`;
    await writeFile(join(directory, 'project.godot'), project);
    const scene = join(directory, 'casters.tscn');
    if (eachCaster)
      await copyFile(new URL('./shadowSelection.gd', import.meta.url), join(directory, 'shadowSelection.gd'));
    for (const [mode, result] of results.entries()) {
      result.reference = [];
      for (const [index, count] of result.shadowObjects.entries()) {
        const pose = workload.pose(mode, index);
        const source = shadowScene(pose, mode);
        await writeFile(scene, source);
        const out = join(directory, `frame-${mode}-${index}.png`);
        const options = record ? { ...canvas, ...record.reference } : { mode: 'in-game' };
        const { renderer, warnings, gpuTime } = await renderReference({ scene, out, ...options });
        if (renderer?.method !== 'forward_plus' || !renderer.viewport?.visible.objects)
          throw new Error('Expected a visible scene with Forward+ shadow counters');
        const { objects, drawCalls } = renderer.viewport.shadow;
        const casters = eachCaster
          ? eachShadowCaster(directory, pose.masks, 1 << mode, renderer.viewport)
          : undefined;
        const webgl = await record?.capture({ source, project, canvas, out, objects, drawCalls });
        result.reference.push({
          view: pose.view.name,
          renderer,
          warnings,
          gap: count - objects,
          casters,
          webgl,
          gpuTime,
        });
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
