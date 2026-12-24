import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** What three culls and picks a skinned mesh by. It computes each once, in world space, where it is null. */
interface SkinnedBounds {
  boundingSphere: THREE.Sphere | null;
  boundingBox: THREE.Box3 | null;
}

/** Only {@link moveSkinnedBounds} writes it. An empty `moved` equals no sphere of a mesh with vertices. */
const spheresOf = perObject((_: THREE.SkinnedMesh) => ({
  /** The sphere from the vertices, and the way from the world to the skeleton frame that stood then. */
  computed: new THREE.Sphere(),
  toFrame: new THREE.Matrix4(),
  /** The sphere of the last move. Another one on the mesh comes from the vertices since. */
  moved: new THREE.Sphere(),
}));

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
  if (!boundingSphere) return;
  const { computed, toFrame, moved } = spheresOf(mesh);
  if (!boundingSphere.equals(moved)) {
    computed.copy(boundingSphere);
    toFrame.copy(from).invert();
  }
  // From the computed sphere, not the moved one: steps too small to refuse add up to one that is not.
  step.multiplyMatrices(to, toFrame);
  if (keepsSpheres(step)) {
    moved.copy(boundingSphere.copy(computed).applyMatrix4(step));
    return;
  }
  moved.makeEmpty();
  bounds.boundingSphere = null;
}

/** How far the lengths and the angles of the axes may lie apart, for matrices from the floats of a scene. */
const AXIS_TOLERANCE = 1e-5;
const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/**
 * Whether `matrix` moves, turns and scales evenly. Any other one needs the vertices for a new sphere.
 * @perFrame
 */
function keepsSpheres(matrix: THREE.Matrix4): boolean {
  x.setFromMatrixColumn(matrix, 0);
  y.setFromMatrixColumn(matrix, 1);
  z.setFromMatrixColumn(matrix, 2);
  const size = x.lengthSq();
  const unevenness = Math.max(
    Math.abs(y.lengthSq() - size),
    Math.abs(z.lengthSq() - size),
    Math.abs(x.dot(y)),
    Math.abs(y.dot(z)),
    Math.abs(z.dot(x))
  );
  return unevenness < size * AXIS_TOLERANCE;
}
