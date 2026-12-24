import type { AnimationAction, Object3D } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { contributesToPose } from './contributesToPose';

interface SurfacePose {
  weights: number[];
  activeMixers: number;
  authored?: Map<number, number>;
}

const surfacePose = perObject((weights: number[]): SurfacePose => ({ weights, activeMixers: 0 }));
/** Written only by writeAuthoredBlendShape. Collected with its root. */
// eslint-disable-next-line no-restricted-syntax -- only clones with authored weights publish a pose
const authoredSurfaces = new WeakMap<Object3D, Set<SurfacePose>>();

/** Records the weight and publishes it when no mixer owns the surface. */
export function writeAuthoredBlendShape(
  root: Object3D,
  weights: number[],
  index: number,
  weight: number
): void {
  let surfaces = authoredSurfaces.get(root);
  if (!surfaces) {
    surfaces = new Set();
    authoredSurfaces.set(root, surfaces);
  }
  const pose = surfacePose(weights);
  surfaces.add(pose);
  (pose.authored ??= new Map()).set(index, weight);
  if (pose.activeMixers === 0) weights[index] = weight;
}

/** Clears the earlier weights before reapplying the current file properties. */
export function resetAuthoredBlendShapes(root: Object3D): void {
  const surfaces = authoredSurfaces.get(root);
  if (!surfaces) return;
  for (const { authored, weights, activeMixers } of surfaces) {
    for (const index of authored!.keys()) {
      authored!.set(index, 0);
      if (activeMixers === 0) weights[index] = 0;
    }
  }
}

/** Releases the surface to the latest file values after the last mixer stops writing. */
export function trackBlendShapePlayback(weights: number[], actions: readonly AnimationAction[]): () => void {
  const pose = surfacePose(weights);
  let active = false;
  return () => {
    const next = actions.some(contributesToPose);
    if (active === next) return;
    active = next;
    pose.activeMixers += active ? 1 : -1;
    if (pose.activeMixers === 0 && pose.authored) {
      // Three releases to its old baseline and skips writing unchanged samples while playing.
      for (const [index, weight] of pose.authored) weights[index] = weight;
    }
  };
}
