import type * as THREE from 'three';
import { bakeImportedScene, frameGroupPath, godotBoneRest } from './godotNodes';
import type { RootScale } from './types';

/** Applies an **Import sidecar**'s root scale to a loaded template, once for all its clones (ADR-0028). */
export function applyRootScale(root: THREE.Object3D, rootScale: RootScale | null): void {
  if (!rootScale) return;
  const { scale, bake } = rootScale;

  // False scales the root, which carries to those later children, as in Godot.
  if (!bake) {
    root.scale.multiplyScalar(scale);
    return;
  }

  bakeImportedScene(root, scale);
  const children = bakedChildren(root);
  bakeClips(root, children, scale);
  // The root of a `GODOT_single_root` file is a glTF node, whose basis holds no bake.
  root.position.multiplyScalar(scale);
  for (const group of root.children)
    if (frameGroupPath(group) !== undefined) group.position.multiplyScalar(scale);
  for (const child of children) {
    child.position.multiplyScalar(scale);
    child.scale.multiplyScalar(scale);
    // A promoted root joint reads its original glTF transform after its mesh has moved.
    const rest = godotBoneRest(child);
    if (rest) {
      for (const axis of [0, 1, 2] as const) {
        rest.position[axis] *= scale;
        rest.scale[axis] *= scale;
      }
    }
  }
}

/** Two tracks can share the values of one glTF accessor, so the scaled ones take an array of their own. */
export function scaleValues(track: THREE.KeyframeTrack, factor: number): void {
  track.values = track.values.map((value) => value * factor);
}

// resource_importer_scene.cpp:561-568
function bakeClips(root: THREE.Object3D, children: readonly THREE.Object3D[], scale: number): void {
  if (!root.animations.length) return;
  // GLTFLoader names a track by the name of its object, or by the uuid of an object with none.
  const baked = new Set(
    children.flatMap(({ name, uuid }) => [`${name || uuid}.position`, `${name || uuid}.scale`])
  );
  baked.add(`${root.name || root.uuid}.position`);
  for (const { tracks } of root.animations)
    for (const track of tracks) if (baked.has(track.name)) scaleValues(track, scale);
}

/**
 * The direct children of `root` as Godot has them. A frame group is no node of the scene, so the
 * bake reaches what it holds, and a transform a scene writes to the group replaces nothing of it.
 */
export function bakedChildren(root: THREE.Object3D): THREE.Object3D[] {
  return root.children.flatMap((child) =>
    frameGroupPath(child) === undefined ? [child] : bakedChildren(child)
  );
}
