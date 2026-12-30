import * as THREE from 'three';
import { instanceAs } from '../testing/reactThreeTestInstance';
import type { TestRenderer } from '../../../r3f/testing/GizmoScene';
import { drawSkeleton } from '../../../shaders/pipeline/drawable';

/** Each skeleton gizmo, its material and the world position of each vertex, as the GPU skins it. */
export function drawnBoneGizmos(renderer: TestRenderer) {
  const lines = renderer.scene
    .findAllByType('LineSegments')
    .map(({ instance }) => instanceAs<THREE.LineSegments>({ instance }));
  // The renderer lists an object in a GLB clone below its React parent and below its three parent.
  return [...new Set(lines)]
    .filter((line) => drawSkeleton(line) !== null)
    .map((gizmo) => ({
      lines: gizmo,
      material: gizmo.material as THREE.Material,
      ends: drawnEnds(gizmo),
    }));
}

function drawnEnds(lines: THREE.LineSegments): number[][] {
  lines.updateWorldMatrix(true, false);
  const skeleton = drawSkeleton(lines)!;
  for (const bone of skeleton.bones) bone.updateWorldMatrix(true, false);
  skeleton.update();
  const { position } = lines.geometry.attributes as Record<string, THREE.BufferAttribute>;
  return Array.from({ length: position!.count }, (_, i) =>
    skinned(new THREE.Vector3().fromBufferAttribute(position!, i), lines.geometry, i, skeleton.boneMatrices!)
      .applyMatrix4(lines.matrixWorld)
      .toArray()
      .map((value) => Number(value.toFixed(4)) + 0)
  );
}

/** The sum of what each bone of `vertex` makes of `point`, by its weight. */
function skinned(
  point: THREE.Vector3,
  geometry: THREE.BufferGeometry,
  vertex: number,
  matrices: Float32Array
) {
  const { skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  const sum = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  for (let slot = 0; slot < skinIndex!.itemSize; slot++) {
    matrix.fromArray(matrices, skinIndex!.getComponent(vertex, slot) * 16);
    sum.addScaledVector(point.clone().applyMatrix4(matrix), skinWeight!.getComponent(vertex, slot));
  }
  return sum;
}

/** The octahedron and both axis crosses of one bone, two ends for each segment. */
export const ENDS_PER_BONE = 48;
/** The first end of the first axis at the root of a bone, after its octahedron. */
export const FIRST_AXIS_END = 36;

/** What the material of a selected skeleton does and the unselected one does not. */
export const SELECTED_DEPTH_PULL = 'POSITION.z = mix(POSITION.z, POSITION.w, 0.998);';
