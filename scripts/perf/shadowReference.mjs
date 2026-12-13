import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderReference } from '../godot-ref/run.mjs';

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

export async function checkShadowCounts(workload, results, width, height) {
  const directory = await mkdtemp(join(tmpdir(), 'shadow-counts-'));
  try {
    await writeFile(
      join(directory, 'project.godot'),
      `config_version=5
[display]
window/size/viewport_width=${width}
window/size/viewport_height=${height}
[rendering]
renderer/rendering_method="forward_plus"
`
    );
    const scene = join(directory, 'casters.tscn');
    for (const [mode, result] of results.entries()) {
      result.reference = [];
      for (const [index, count] of result.shadowObjects.entries()) {
        const pose = workload.pose(mode, index);
        await writeFile(scene, shadowScene(pose, mode));
        const out = join(directory, `frame-${mode}-${index}.png`);
        const { renderer, warnings } = await renderReference({ scene, mode: 'in-game', out });
        if (renderer?.method !== 'forward_plus' || !renderer.viewport?.visible.objects)
          throw new Error('Expected a visible scene with Forward+ shadow counters');
        const { objects } = renderer.viewport.shadow;
        result.reference.push({ view: pose.view.name, renderer, warnings, gap: count - objects });
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
