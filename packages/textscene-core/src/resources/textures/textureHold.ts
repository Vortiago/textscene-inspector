import type * as THREE from 'three';

/** A draw can still sample its previous source while the next one uploads in rows. */
export const HOLD_TEXTURE = Symbol('hold texture');

export interface HoldableTexture extends THREE.Texture {
  [HOLD_TEXTURE]?(): () => void;
}
