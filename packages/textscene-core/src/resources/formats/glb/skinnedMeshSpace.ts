import * as THREE from 'three';
import { bakedBoneScale, frameGroupPath, godotJoint, skinnedMeshSkeleton } from './godotNodes';
import { meshInstanceSurfaces, skinnedSurfaces } from './meshInstances';
import { moveSkinnedBounds } from './skinnedMeshBounds';

interface Placement {
  /** The skeleton frame, which the bones pose the vertices in. */
  readonly frame: THREE.Object3D;
  /** What holds the mesh's own transform: the frame, or world space for a top_level mesh. */
  space: THREE.Object3D;
  /** The own transform of the mesh, as its last matrix update composed it. */
  readonly own: THREE.Matrix4;
  /** What a relay lays between the space and the mesh's own transform, or null. */
  correction: THREE.Matrix4 | null;
  /** The baked root scale from the vertices to the node, which no object above the mesh holds. */
  readonly bake: number;
  /** Whether the object is a surface with no bones, which draws at the node and not in world space. */
  readonly drawsAtNode: boolean;
  /** The world matrix of the frame at the last matrix update, where the bounds of each surface stand. */
  readonly boundsFrame: THREE.Matrix4;
}

export type PlacedMeshPose = Pick<Placement, 'space' | 'correction' | 'own'>;

// eslint-disable-next-line no-restricted-syntax -- a placement records the frame before any pose changes a parent
const placements = new WeakMap<THREE.Object3D, Placement>();

export function placedMeshFrame(object: THREE.Object3D): THREE.Object3D | undefined {
  return placements.get(object)?.frame;
}

/**
 * The own transform of the skinned mesh `object`, its correction and the space that holds them, or undefined.
 * @perFrame
 */
export function placedMeshPose(object: THREE.Object3D): PlacedMeshPose | undefined {
  return placements.get(object);
}

/** Puts the own transform of a placed mesh in `space`, until {@link leavePlacedMeshSpace} ends it. */
export function setPlacedMeshSpace(mesh: THREE.Object3D, space: THREE.Object3D): void {
  const placement = placements.get(mesh);
  if (placement) placement.space = space;
}

/** Puts a placed mesh that still stands in `space` back in its skeleton frame. */
export function leavePlacedMeshSpace(mesh: THREE.Object3D, space: THREE.Object3D): void {
  const placement = placements.get(mesh);
  if (placement?.space === space) placement.space = placement.frame;
}

/** Lays `correction` between a placed mesh and its space. Null ends it. The next matrix update draws it. */
export function setPlacedMeshCorrection(mesh: THREE.Object3D, correction: THREE.Matrix4 | null): void {
  const placement = placements.get(mesh);
  if (placement) placement.correction = correction;
}

const drawnToNode = new THREE.Matrix4();
const parentInverse = new THREE.Matrix4();

/* A joint may have more bones above it than those the skin names (skin_tool.cpp:642-646). */
export function skeletonFrame(mesh: THREE.SkinnedMesh): THREE.Object3D | null {
  const bone = nearestBone(mesh.skeleton.bones);
  if (!bone) return null;
  const path = godotJoint(bone)?.skeleton;
  if (path !== undefined) {
    for (let parent = bone.parent; parent; parent = parent.parent) {
      if (frameGroupPath(parent) === path) return parent;
    }
  }
  return bone.parent;
}

function depthOf(object: THREE.Object3D): number {
  return object.parent ? depthOf(object.parent) + 1 : 0;
}

/** The first of the bones that is nearest the root, or undefined for none. */
function nearestBone(bones: readonly THREE.Bone[]): THREE.Bone | undefined {
  let nearest: THREE.Bone | undefined;
  for (let i = 0; i < bones.length; i++) {
    if (!nearest || depthOf(bones[i]!) < depthOf(nearest)) nearest = bones[i];
  }
  return nearest;
}

type UpdateMatrix = THREE.Object3D['updateMatrix'];

/** The `updateMatrix` of a placed mesh whose own transform `compose` writes to its matrix. */
export function updateInSkeletonSpace(compose: UpdateMatrix): UpdateMatrix {
  return function (this: THREE.Object3D): void {
    compose.call(this);
    const placement = placements.get(this);
    if (!placement) return;
    const { frame, space, own, correction } = placement;
    own.copy(this.matrix);
    if (!this.parent) return;
    if (correction) this.matrix.premultiply(correction);
    // The frame may sit later in tree order, so its matrix would still be last update's.
    frame.updateWorldMatrix(true, false);
    keepBoundsInFrame(this, placement);
    writeDrawnToNode(placement, drawnToNode);
    if (this.parent === space) {
      this.matrix.multiply(drawnToNode);
      return;
    }
    parentInverse.copy(this.parent.matrixWorld).invert();
    // local = parent^-1 * W * O * S^-1, so world = W * O * S^-1: W is the `space`, S the `frame`.
    this.matrix.premultiply(space.matrixWorld).multiply(drawnToNode).premultiply(parentInverse);
  };
}

function keepBoundsInFrame(mesh: THREE.Object3D, { frame, boundsFrame }: Placement): void {
  if (boundsFrame.equals(frame.matrixWorld)) return;
  moveDrawnBounds(mesh, boundsFrame, frame.matrixWorld);
  boundsFrame.copy(frame.matrixWorld);
}

/** Moves the bounds of each skinned surface of a placed mesh, and of each overlay on one. */
function moveDrawnBounds(object: THREE.Object3D, from: THREE.Matrix4, to: THREE.Matrix4): void {
  if ('isSkinnedMesh' in object) moveSkinnedBounds(object as THREE.SkinnedMesh, from, to);
  for (const child of object.children) {
    if ('isSkinnedMesh' in child && !placements.has(child)) moveDrawnBounds(child, from, to);
  }
}

function writeDrawnToNode({ frame, bake, drawsAtNode }: Placement, target: THREE.Matrix4): void {
  if (drawsAtNode) target.makeScale(bake, bake, bake);
  else target.copy(frame.matrixWorld).invert();
}

function writeNodeToDrawn({ frame, bake, drawsAtNode }: Placement, target: THREE.Matrix4): void {
  if (drawsAtNode) target.makeScale(1 / bake, 1 / bake, 1 / bake);
  else target.copy(frame.matrixWorld);
}

/** The `updateMatrix` of a child of the placed `mesh`, which stands at the mesh's node at its own scale. */
export function updateAtPlacedNode(mesh: THREE.Object3D): UpdateMatrix | undefined {
  const placement = placements.get(mesh);
  if (!placement) return undefined;
  return function (this: THREE.Object3D): void {
    writeNodeToDrawn(placement, this.matrix);
    this.matrix.scale(this.scale);
    this.matrixWorldNeedsUpdate = true;
  };
}

/**
 * The matrix Godot gives the node `object` stands for, in `target`. A skinned mesh below a
 * Skeleton3D is the frame times its own transform, where three's world matrix is `S * O * S^-1`.
 * Bounds, and the pose a visibility range measures, ask for this one.
 *
 * @canonical The Godot world matrix of a node in an instanced GLB, which is not three's for a skinned mesh
 * @perFrame
 */
export function godotMatrixWorld(object: THREE.Object3D, target: THREE.Matrix4): THREE.Matrix4 {
  const placement = placements.get(object) ?? placementOfHolder(object);
  if (!placement) return target.copy(object.matrixWorld);
  return writeNodeWorld(placement, target);
}

/** @perFrame */
function writeNodeWorld({ space, correction, own }: Placement, target: THREE.Matrix4): THREE.Matrix4 {
  target.copy(space.matrixWorld);
  if (correction) target.multiply(correction);
  return target.multiply(own);
}

/**
 * @canonical The scale from a surface's vertices to its node, for a baked root scale no matrix above it holds
 * @perFrame
 */
export function vertexScaleOf(object: THREE.Object3D): number {
  return (placements.get(object) ?? placementOfHolder(object))?.bake ?? 1;
}

/** The placement of the mesh node that holds `object`, one of its several surfaces. */
function placementOfHolder(object: THREE.Object3D): Placement | undefined {
  return 'isSkinnedMesh' in object && object.parent ? placements.get(object.parent) : undefined;
}

/** The object of each Skeleton3D and BoneAttachment3D of a clone, by its path. */
export type FrameGroups = ReadonlyMap<string, THREE.Object3D>;

/** Call once on the object of a skinned mesh whose Godot node sits below its Skeleton3D. */
export function placeSkinnedMeshInSkeletonSpace(mesh: THREE.Object3D, groups: FrameGroups): void {
  const skinned = skinnedSurfaces(mesh);
  for (const surface of skinned) {
    // Godot reads the vertices in skeleton space, whatever transform the glTF gives the mesh.
    surface.bind(surface.skeleton, new THREE.Matrix4());
    // The attached mode of three cancels the transform of the mesh.
    surface.bindMode = THREE.DetachedBindMode;
  }
  const placement = placementOf(mesh, skinned[0], groups);
  if (placement) {
    placements.set(mesh, placement);
    for (const surface of meshInstanceSurfaces(mesh))
      if (surface !== mesh && !('isSkinnedMesh' in surface)) standAtNode(surface, placement);
  }
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
  mesh.updateMatrix = updateInSkeletonSpace(THREE.Object3D.prototype.updateMatrix);
}

function placementOf(
  mesh: THREE.Object3D,
  skinned: THREE.SkinnedMesh | undefined,
  groups: FrameGroups
): Placement | undefined {
  // A mesh with no bones names its Skeleton3D by path alone.
  const frame = skinned ? skeletonFrame(skinned) : groups.get(skinnedMeshSkeleton(mesh) ?? '');
  if (!frame) return undefined;
  const own = new THREE.Matrix4();
  const bake = frame.parent ? bakedBoneScale(frame.parent) : 1;
  const boundsFrame = new THREE.Matrix4();
  const drawsAtNode = !skinned && 'geometry' in mesh;
  return { frame, space: frame, own, correction: null, bake, drawsAtNode, boundsFrame };
}

/** Writes the world matrix of `surface` alone, so its own matrix stays its place in the node. */
function standAtNode(surface: THREE.Object3D, placement: Placement): void {
  surface.scale.setScalar(placement.bake);
  surface.matrixWorldAutoUpdate = false;
  surface.updateMatrix = function (): void {
    THREE.Object3D.prototype.updateMatrix.call(this);
    writeNodeWorld(placement, this.matrixWorld).multiply(this.matrix);
  };
  surface.updateMatrix();
}
