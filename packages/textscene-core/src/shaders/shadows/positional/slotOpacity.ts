import type * as THREE from 'three';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas.js';

/** A shadow that holds a slot of the atlas, or none. */
export interface SlottedShadow extends THREE.LightShadow {
  slot: PositionalShadowSlot | null;
  /** The opacity the light last wrote through `intensity`. */
  opacity: number;
  /** From the space of `view` to the light's own, or to the atlas for a spot, which ignores `light`. */
  viewToLookup(view: THREE.Camera, target: THREE.Matrix4, light: THREE.Object3D): THREE.Matrix4;
}

/** A slotted shadow that looks up through paraboloids: an omni or an area light's. */
export interface ParaboloidShadow extends SlottedShadow {
  /** In units of the atlas. `zw` is an omni's step to its second paraboloid, or an area's side. */
  slotRect(target: THREE.Vector4): THREE.Vector4 | null;
}

/** On the prototype, as `LightShadow` assigns `intensity`. */
export function readIntensityThroughSlot(shadowClass: { prototype: SlottedShadow }): void {
  Object.defineProperty(shadowClass.prototype, 'intensity', {
    get(this: SlottedShadow) {
      // light_storage.cpp:948-952, :1027
      return this.slot === null ? 0 : this.opacity;
    },
    set(this: SlottedShadow, opacity: number) {
      this.opacity = opacity;
    },
    configurable: true,
  });
}
