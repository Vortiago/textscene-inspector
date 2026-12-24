/**
 * `computeWorldBoundingBox`, the subtree world-space AABB that replaces
 * `THREE.Box3.setFromObject`. That prefers `SkinnedMesh.boundingBox`, a posed box
 * that a cloned GLTF skinned mesh holds far from the origin. Godot's editor also
 * selects by the mesh AABB, not the live pose.
 */
import * as THREE from 'three';
import { isDrawnAsRun } from '../shaders/pipeline/repeats/repeatedDraw';
import { drawPlaceOf } from '../shaders/pipeline/drawPlace';
import { transformBox } from '../shaders/pipeline/transformBox';
import { godotMatrixWorld, vertexScaleOf } from '../resources/formats/glb/skinnedMeshSpace';
import { hasSurface, type Aabb } from '../godot/math/aabb';
import { copyAabb } from './visibilityRange/placements';
import { isEditorHelper, isNodeIcon } from './editorHelpers';

const _box = /*@__PURE__*/ new THREE.Box3();
const _matrix = /*@__PURE__*/ new THREE.Matrix4();

/**
 * Object3D that may carry geometry and/or an object-level bounding box
 * (`InstancedMesh` / `BatchedMesh`).
 */
interface BoundsBearing extends THREE.Object3D {
  geometry?: THREE.BufferGeometry;
  isInstancedMesh?: boolean;
  isBatchedMesh?: boolean;
  boundingBox?: THREE.Box3 | null;
  computeBoundingBox?: () => void;
}

/**
 * Union of every descendant's world-space box, after a refresh of the world matrices: the drawn
 * geometry and the explicit AABB of a node ({@link godotAabbUserData}). Returns an empty box when
 * there is none. Editor chrome adds nothing, as the selection box of Godot unions `get_aabb` alone
 * (`node_3d_editor_plugin.cpp:5029-5065`). A node icon adds nothing either: its size follows the
 * camera, so it has no place in the scene.
 * @perFrame
 */
export function computeWorldBoundingBox(
  object: THREE.Object3D,
  // eslint-disable-next-line frame/no-garbage -- callers on the frame path supply their own target.
  target: THREE.Box3 = new THREE.Box3(),
  /** A descendant whose whole subtree is left out, such as another item's geometry. */
  skipsSubtree?: (descendant: THREE.Object3D) => boolean
): THREE.Box3 {
  object.updateWorldMatrix(true, true);
  return currentWorldBoundingBox(object, target, skipsSubtree);
}

/**
 * {@link computeWorldBoundingBox} over the world matrices as they stand, which the caller keeps current.
 * @perFrame
 */
export function currentWorldBoundingBox(
  object: THREE.Object3D,
  target: THREE.Box3,
  skipsSubtree?: (descendant: THREE.Object3D) => boolean
): THREE.Box3 {
  target.makeEmpty();
  unionSubtree(object, target, skipsSubtree);
  return target;
}

/** @perFrame */
function unionSubtree(
  object: THREE.Object3D,
  target: THREE.Box3,
  skipsSubtree: ((descendant: THREE.Object3D) => boolean) | undefined
): void {
  unionOwnBox(object, target);
  const { children } = object;
  for (let index = 0; index < children.length; index++) {
    const child = children[index]!;
    if (!isEditorHelper(child) && !skipsSubtree?.(child)) unionSubtree(child, target, skipsSubtree);
  }
}

/** Where an object records that its node gives the editor no box of its own. */
const BOXLESS_KEY = 'godotBoxless';

/**
 * The userData of a draw whose node's `get_aabb` is `AABB()`, as a CPUParticles3D's is
 * (`cpu_particles_3d.cpp:43-45`): the selection box and the framing leave it out. On each draw, not
 * a group: the framing measures each drawable object on its own.
 */
export function boxlessUserData(): { godotBoxless: true } {
  return { [BOXLESS_KEY]: true };
}

/** Where an object records that its geometry's box bounds it, though the geometry is instanced. */
const GEOMETRY_BOX_KEY = 'godotGeometryBox';

/**
 * Whether `object` draws instances: its box unions every one, unposed, so a GridMap frames all its tiles.
 * @canonical Whether an object draws instances, for its bounds
 * @perFrame
 */
export function drawsInstances(object: THREE.Object3D): boolean {
  const bearing = object as BoundsBearing;
  return Boolean(
    bearing.isInstancedMesh || bearing.isBatchedMesh || (bearing.geometry && isInstanced(bearing.geometry))
  );
}

/** @perFrame */
function isInstanced(geometry: THREE.BufferGeometry): boolean {
  // three keys a run's program while its source is patched as instanced, and each member keeps its own box.
  return (geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry && !isDrawnAsRun(geometry);
}

/**
 * Marks an instanced draw, as a canvas batch, as bounded by its geometry box, or clears the mark.
 * @canonical Mark an instanced draw as bounded by its geometry box
 * @perFrame
 */
export function setGeometryBoxBound(object: THREE.Object3D, isBoxBound: boolean): void {
  if (isBoxBound) object.userData[GEOMETRY_BOX_KEY] = true;
  else delete object.userData[GEOMETRY_BOX_KEY];
}

const AABB_KEY = 'godotAabb';

/**
 * The userData of an object that stands for the `get_aabb` of its node, in the node's space. A node
 * with a box and no drawn geometry of that size, such as a Decal, mounts it.
 */
export function godotAabbUserData(aabb: Aabb): { godotAabb: Aabb } {
  return { [AABB_KEY]: aabb };
}

const FRAME_AABB_KEY = 'godotFrameAabb';

/**
 * The userData of an object that stands for the `get_aabb` of its node, in the node's space, for the
 * camera to frame on. Unlike {@link godotAabbUserData}, an empty box still frames, as the point it
 * is, and the selection and hover boxes leave it out.
 */
export function frameAabbUserData(aabb: Aabb): { godotFrameAabb: Aabb } {
  return { [FRAME_AABB_KEY]: aabb };
}

/**
 * Writes the world box an object frames its node on to `target`, or returns null for an object that has none.
 * @perFrame
 */
export function frameBoxOf(object: THREE.Object3D, target: THREE.Box3): THREE.Box3 | null {
  const aabb = object.userData[FRAME_AABB_KEY] as Aabb | undefined;
  if (!aabb) return null;
  object.updateWorldMatrix(true, false);
  return worldBoxOf(object, aabb, target);
}

/** Writes `aabb`, in the space of `object`, to `target` as a world box. */
function worldBoxOf(object: THREE.Object3D, aabb: Aabb, target: THREE.Box3): THREE.Box3 {
  copyAabb(target, aabb);
  return transformBox(target, object.matrixWorld);
}

function unionExplicitBox(object: THREE.Object3D, aabb: Aabb, target: THREE.Box3): void {
  if (!hasSurface(aabb.size)) return;
  target.union(worldBoxOf(object, aabb, _box));
}

/** @perFrame */
function unionOwnBox(object: THREE.Object3D, target: THREE.Box3): void {
  const explicit = object.userData[AABB_KEY] as Aabb | undefined;
  if (explicit) {
    unionExplicitBox(object, explicit, target);
    return;
  }
  if (isNodeIcon(object) || object.userData[BOXLESS_KEY] === true) return;
  // `godotMatrixWorld` places a surface but not its extra passes, and the surface gives their box.
  if (drawPlaceOf(object).pass > 0) return;
  if (drawnWorldBox(object, _box)) target.union(_box);
}

/**
 * Writes the world box round all `object` draws, placed as Godot places it, to `target`.
 * @canonical The world box round all a draw shows
 * @perFrame
 */
export function drawnWorldBox(object: THREE.Object3D, target: THREE.Box3): THREE.Box3 | null {
  const box = drawnLocalBox(object);
  if (!box) return null;
  scaleBox(target.copy(box), vertexScaleOf(object));
  return transformBox(target, godotMatrixWorld(object, _matrix));
}

/**
 * @canonical Scale a box about the origin by a positive factor
 * @perFrame
 */
export function scaleBox(box: THREE.Box3, factor: number): void {
  if (factor === 1) return;
  box.min.multiplyScalar(factor);
  box.max.multiplyScalar(factor);
}

/**
 * The box in `object`'s space round all it draws, or nothing without geometry or a known box.
 * @perFrame
 */
function drawnLocalBox(object: THREE.Object3D): THREE.Box3 | null {
  const bearing = object as BoundsBearing;
  const geometry = bearing.geometry;
  if (!geometry) return null;
  // A draw marked by `setGeometryBoxBound`, as any other mesh, reads the bind-pose `geometry.boundingBox`.
  const isBoxOnObject = object.userData[GEOMETRY_BOX_KEY] !== true && drawsInstances(object);
  const src = isBoxOnObject ? bearing : geometry;
  if (src.boundingBox === null) src.computeBoundingBox?.();
  return src.boundingBox ?? null;
}
