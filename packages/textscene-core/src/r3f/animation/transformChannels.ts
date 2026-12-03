import type { Object3D } from 'three';

const isPositionTrack = (property: string) => property.startsWith('.position');

/** Copies the selected action's actual output, including blended tracks sharing a binding. */
export function transformChannels(properties: Set<string>) {
  const copy: ((from: Object3D, to: Object3D) => void)[] = [];
  for (const property of ['position', 'scale', 'rotation'] as const) {
    if (property === 'rotation' && properties.has('.quaternion')) {
      copy.push((from, to) => to.quaternion.copy(from.quaternion));
    } else if (property !== 'rotation' && properties.has('.' + property)) {
      copy.push((from, to) => to[property].copy(from[property]));
    } else {
      for (const axis of ['x', 'y', 'z'] as const) {
        if (properties.has('.' + property + '[' + axis + ']'))
          copy.push((from, to) => {
            to[property][axis] = from[property][axis];
          });
      }
    }
  }
  return {
    positionOnly: [...properties].every(isPositionTrack),
    copy(from: Object3D, to: Object3D) {
      for (const part of copy) part(from, to);
    },
  };
}
