import type { Object3D } from 'three';

const isPositionTrack = (property: string) => property.startsWith('.position');

/**
 * @canonical Copying the transform channels bound by an animation action
 * Copies the selected action's actual output, including blended tracks sharing a binding.
 */
export function transformChannels(properties: Set<string>) {
  const copy: ((from: Object3D, to: Object3D) => void)[] = [];
  let eulerKeyed = false;
  let firstBasis = 0;
  for (const property of ['position', 'scale', 'rotation'] as const) {
    if (property === 'rotation' && properties.has('.quaternion')) {
      copy.push((from, to) => to.quaternion.copy(from.quaternion));
    } else if (property !== 'rotation' && properties.has('.' + property)) {
      copy.push((from, to) => to[property].copy(from[property]));
    } else {
      for (const axis of ['x', 'y', 'z'] as const) {
        if (properties.has('.' + property + '[' + axis + ']')) {
          if (property === 'rotation') eulerKeyed = true;
          copy.push((from, to) => {
            to[property][axis] = from[property][axis];
          });
        }
      }
    }
    if (property === 'position') firstBasis = copy.length;
  }
  function alignEuler(from: Object3D, to: Object3D) {
    if (eulerKeyed && to.rotation.order !== from.rotation.order) to.rotation.reorder(from.rotation.order);
  }
  return {
    alignEuler,
    positionOnly: [...properties].every(isPositionTrack),
    copyBasis(from: Object3D, to: Object3D) {
      alignEuler(from, to);
      for (let i = firstBasis; i < copy.length; i++) copy[i]!(from, to);
    },
    copy(from: Object3D, to: Object3D) {
      for (const part of copy) part(from, to);
    },
  };
}
