import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** Work a frame of `gl`'s view lacks, which each owner, such as a world or a sky, notes once a frame. */
export interface AwaitedWork {
  /** @perFrame */
  note(gl: THREE.WebGLRenderer, owner: object, isAwaiting: boolean): void;
  /** Whether any owner in `gl`'s view awaits, so its frame is not whole. @perFrame */
  isAwaiting(gl: THREE.WebGLRenderer): boolean;
}

function createAwaitedWork(): AwaitedWork {
  const awaitingOf = perObject((_gl: THREE.WebGLRenderer): Set<object> => new Set());
  return {
    note(gl, owner, isAwaiting) {
      const awaiting = awaitingOf(gl);
      if (isAwaiting) awaiting.add(owner);
      else awaiting.delete(owner);
    },
    isAwaiting: (gl) => awaitingOf(gl).size > 0,
  };
}

/** The worlds with a visible reflection probe that has no capture yet. */
export const probesAwaitingCapture = createAwaitedWork();

/** The skies whose radiance lags a change. */
export const skiesBehindChange = createAwaitedWork();
