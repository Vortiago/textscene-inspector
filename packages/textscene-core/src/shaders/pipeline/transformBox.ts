import type * as THREE from 'three';

/** An affine row's minimum. Swapping the two corners gives its maximum. */
function extreme(
  first: THREE.Vector3,
  last: THREE.Vector3,
  x: number,
  y: number,
  z: number,
  origin: number
): number {
  return (
    x * (x < 0 ? last.x : first.x) + y * (y < 0 ? last.y : first.y) + z * (z < 0 ? last.z : first.z) + origin
  );
}

/**
 * Each world axis takes one endpoint per local axis (transform_3d.h:209-231).
 * Sum products in three's order so a box touching a cull plane stays on the same side.
 * @canonical Transform a three Box3 in place by a world matrix
 * @perFrame
 */
export function transformBox(box: THREE.Box3, matrix: THREE.Matrix4): THREE.Box3 {
  const e = matrix.elements;
  // eslint-disable-next-line frame/use-box-transform -- Projective rows need the corner divisions.
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return box.applyMatrix4(matrix);
  if (box.isEmpty()) return box;
  const { min, max } = box;
  const x = extreme(min, max, e[0], e[4], e[8], e[12]);
  const y = extreme(min, max, e[1], e[5], e[9], e[13]);
  const z = extreme(min, max, e[2], e[6], e[10], e[14]);
  max.set(
    extreme(max, min, e[0], e[4], e[8], e[12]),
    extreme(max, min, e[1], e[5], e[9], e[13]),
    extreme(max, min, e[2], e[6], e[10], e[14])
  );
  min.set(x, y, z);
  return box;
}
