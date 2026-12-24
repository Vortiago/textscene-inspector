import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** In world space. The depth sort of three computes a null sphere once. A null box waits for a caller. */
interface SkinnedBounds {
  boundingSphere: THREE.Sphere | null;
  boundingBox: THREE.Box3 | null;
}

/** Only {@link moveSkinnedBounds} writes it. */
const spheresOf = perObject((_: THREE.SkinnedMesh) => ({
  /** The sphere from the vertices, and the way from the world to the skeleton frame that stood then. */
  computed: new THREE.Sphere(),
  toFrame: new THREE.Matrix4(),
  /** The sphere of the last move. Another one on the mesh comes from the vertices since. */
  moved: new THREE.Sphere(),
}));

/** A rig that starts small or flat gets a new sphere for each growth by this, not one far too large. */
const LONGEST_STRETCH = 2;

const step = new THREE.Matrix4();

// three SkinnedMesh.js:138
/**
 * Moves the bounds of `mesh` with its skeleton frame, from the world matrix `from` to `to`.
 * @perFrame
 */
export function moveSkinnedBounds(mesh: THREE.SkinnedMesh, from: THREE.Matrix4, to: THREE.Matrix4): void {
  const bounds = mesh as unknown as SkinnedBounds;
  bounds.boundingBox = null;
  const { boundingSphere } = bounds;
  // At scale 0 the mesh draws nothing, so its sphere can wait.
  if (!boundingSphere || stretchOf(to) === 0) return;
  const { computed, toFrame, moved } = spheresOf(mesh);
  if (!boundingSphere.equals(moved)) {
    if (isFlat(from)) {
      bounds.boundingSphere = null;
      return;
    }
    computed.copy(boundingSphere);
    toFrame.copy(from).invert();
  }
  // From the computed sphere, not the moved one, so that no rounding and no growth adds up.
  step.multiplyMatrices(to, toFrame);
  const stretch = stretchOf(step);
  if (stretch > LONGEST_STRETCH) {
    bounds.boundingSphere = null;
    return;
  }
  boundingSphere.center.copy(computed.center).applyMatrix4(step);
  boundingSphere.radius = computed.radius * stretch;
  moved.copy(boundingSphere);
}

const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

function readAxes(matrix: THREE.Matrix4): void {
  x.setFromMatrixColumn(matrix, 0);
  y.setFromMatrixColumn(matrix, 1);
  z.setFromMatrixColumn(matrix, 2);
}

/**
 * How much `matrix` lengthens a vector at most, or a little more. It is exact for a scale along the axes.
 * @perFrame
 */
function stretchOf(matrix: THREE.Matrix4): number {
  readAxes(matrix);
  const xy = Math.abs(x.dot(y));
  const yz = Math.abs(y.dot(z));
  const zx = Math.abs(z.dot(x));
  // The largest row sum of the products of the axes bounds the square of the stretch.
  return Math.sqrt(Math.max(x.lengthSq() + xy + zx, y.lengthSq() + xy + yz, z.lengthSq() + yz + zx));
}

/** The part of a full box that the axes of a matrix can fill by rounding alone. */
const ROUNDING_VOLUME = 1e-9;

/**
 * Whether the axes of `matrix` lie in one plane, so that its inverse is rounding alone.
 * @perFrame
 */
function isFlat(matrix: THREE.Matrix4): boolean {
  readAxes(matrix);
  return Math.abs(matrix.determinant()) <= ROUNDING_VOLUME * x.length() * y.length() * z.length();
}
