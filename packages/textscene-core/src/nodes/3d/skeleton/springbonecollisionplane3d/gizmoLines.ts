import { SPRING_BONE_PLANE_GIZMO } from '../../../../godot/editors/gizmoPlugins.js';
import type { Vector3 } from '../../../../godot/math/vector.js';
import { vector3sFlat } from '../../../../resources/shapes/packedElements.js';

/** `SpringBoneCollision3DGizmoPlugin::draw_plane`, `spring_bone_3d_gizmo_plugin.cpp:399-445` */
export function planeGizmoLines(): Float32Array {
  const arrow = arrowSegments();
  const side = dashedSide();
  return vector3sFlat([
    ...[0, 1].flatMap((quarters) => arrow.map((point) => turned(point, quarters))),
    ...[0, 1, 2, 3].flatMap((quarters) => side.map((point) => turned(point, quarters))),
  ]);
}

/** `point` turned about the normal by a number of quarter turns. */
function turned(point: Vector3, quarters: number): Vector3 {
  let { x, z } = point;
  for (let turn = 0; turn < quarters; turn++) [x, z] = [z, -x];
  return { x, y: point.y, z };
}

function arrowSegments(): Vector3[] {
  const { tip, headBase, headHalfWidth, shaftHalfWidth } = SPRING_BONE_PLANE_GIZMO.arrow;
  const outline: Vector3[] = [
    { x: 0, y: tip, z: 0 },
    { x: -headHalfWidth, y: headBase, z: 0 },
    { x: -shaftHalfWidth, y: headBase, z: 0 },
    { x: -shaftHalfWidth, y: 0, z: 0 },
    { x: shaftHalfWidth, y: 0, z: 0 },
    { x: shaftHalfWidth, y: headBase, z: 0 },
    { x: headHalfWidth, y: headBase, z: 0 },
  ];
  return outline.flatMap((point, i) => [point, outline[(i + 1) % outline.length]!]);
}

function dashedSide(): Vector3[] {
  const { size, steps } = SPRING_BONE_PLANE_GIZMO.rect;
  const half = size / 2;
  const points: Vector3[] = [];
  for (let step = 0; step < steps; step += 2) {
    for (const end of [step, step + 1]) points.push({ x: half, y: 0, z: half - (size / steps) * end });
  }
  return points;
}
