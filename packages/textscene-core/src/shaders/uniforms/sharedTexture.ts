import type * as THREE from 'three';

// A mixin's constructor must take `...args: any[]` (TypeScript error 2545).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TextureClass = abstract new (...args: any[]) => THREE.Texture;

/**
 * A clone is the texture: three clones one per material, with stale pixels (r187 `UniformsUtils.js:28-39`).
 *
 * @canonical A texture every material samples as one object
 */
export function sharedTexture<T extends TextureClass>(Base: T) {
  abstract class SharedTexture extends Base {
    override clone(): this {
      return this;
    }
  }
  return SharedTexture;
}

/**
 * A new texture of `Base` that every material samples as one object.
 *
 * @canonical A texture every material samples as one object
 */
export function sharedSlot<T extends new () => THREE.Texture>(Base: T): InstanceType<T> {
  const Slot = class extends sharedTexture(Base) {};
  return new Slot() as InstanceType<T>;
}
