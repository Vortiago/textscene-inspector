import type { Object3D } from 'three';

// Removed slots stay at zero in this pose, so a mixer cannot restore an earlier weight.
// eslint-disable-next-line no-restricted-syntax -- only a clone with authored weights publishes a pose
const authoredBlendShapeWeights = new WeakMap<Object3D, Map<number[], Map<number, number>>>();

/** Records a surface's current authored weight and writes it to the clone. */
export function writeAuthoredBlendShape(
  root: Object3D,
  influences: number[],
  index: number,
  weight: number
): void {
  let pose = authoredBlendShapeWeights.get(root);
  if (!pose) {
    pose = new Map();
    authoredBlendShapeWeights.set(root, pose);
  }
  let slots = pose.get(influences);
  if (!slots) {
    slots = new Map();
    pose.set(influences, slots);
  }
  slots.set(index, weight);
  influences[index] = weight;
}

/** Returns the previous nonzero overrides to the imported pose before applying an edit. */
export function resetAuthoredBlendShapes(root: Object3D): void {
  const pose = authoredBlendShapeWeights.get(root);
  if (!pose) return;
  for (const [influences, slots] of pose) {
    for (const [index, weight] of slots) {
      if (weight === 0) continue;
      influences[index] = 0;
      slots.set(index, 0);
    }
  }
}

/** Restores edited slots after the mixer restores the values it read at playback start. */
export function restoreAuthoredBlendShapes(root: Object3D): void {
  const pose = authoredBlendShapeWeights.get(root);
  if (!pose) return;
  for (const [influences, slots] of pose) {
    for (const [index, weight] of slots) influences[index] = weight;
  }
}
