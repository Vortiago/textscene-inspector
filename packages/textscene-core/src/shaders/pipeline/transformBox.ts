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

const { fround } = Math;

/** `extreme` as a `real_t` holds each product and each sum. */
function storedExtreme(
  first: THREE.Vector3,
  last: THREE.Vector3,
  x: number,
  y: number,
  z: number,
  origin: number
): number {
  const alongX = fround(fround(x) * fround(x < 0 ? last.x : first.x));
  const alongY = fround(fround(y) * fround(y < 0 ? last.y : first.y));
  const alongZ = fround(fround(z) * fround(z < 0 ? last.z : first.z));
  return fround(fround(fround(fround(origin) + alongX) + alongY) + alongZ);
}

/**
 * Keep three's sum order at plane boundaries when selecting endpoints (transform_3d.h:209-231).
 * @canonical Transform a three Box3 in place by a world matrix
 * @perFrame
 */
export function transformBox(box: THREE.Box3, matrix: THREE.Matrix4): THREE.Box3 {
  const e = matrix.elements;
  // eslint-disable-next-line frame/use-box-transform -- Projective rows need the corner divisions.
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return box.applyMatrix4(matrix);
  return placeBox(box, e, extreme);
}

/**
 * `transformBox` in the 32 bits Godot stores a box in, for an affine matrix.
 * @canonical Transform a box where its last bits decide, such as which of two lights lies nearer
 * @perFrame transform_3d.h:209-231
 */
export function transformStoredBox(box: THREE.Box3, matrix: THREE.Matrix4): THREE.Box3 {
  return placeBox(box, matrix.elements, storedExtreme);
}

function placeBox(box: THREE.Box3, e: THREE.Matrix4['elements'], leastOf: typeof extreme): THREE.Box3 {
  if (box.isEmpty()) return box;
  const { min, max } = box;
  const x = leastOf(min, max, e[0], e[4], e[8], e[12]);
  const y = leastOf(min, max, e[1], e[5], e[9], e[13]);
  const z = leastOf(min, max, e[2], e[6], e[10], e[14]);
  max.set(
    leastOf(max, min, e[0], e[4], e[8], e[12]),
    leastOf(max, min, e[1], e[5], e[9], e[13]),
    leastOf(max, min, e[2], e[6], e[10], e[14])
  );
  min.set(x, y, z);
  return box;
}
