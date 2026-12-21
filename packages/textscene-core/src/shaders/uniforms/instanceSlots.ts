import type * as THREE from 'three';

/** What a draw reads of an instance's uniforms: the first slot, or -1 with none. */
export interface InstanceSlots {
  readonly location: number;
  readonly version?: number;
}

const INSTANCE_UNIFORMS_KEY = 'godotInstanceUniforms';

/** The `userData` that gives each draw of an object the slots of `slots`, or none for null. */
export const instanceUniformsUserData = (slots: InstanceSlots | null) =>
  slots ? { [INSTANCE_UNIFORMS_KEY]: slots } : {};

/** Gives each draw of `object` the slots of `slots`, or none: `set_instance_shader_uniforms_offset`. */
export function setInstanceUniforms(object: THREE.Object3D, slots: InstanceSlots | null): void {
  if (slots) object.userData[INSTANCE_UNIFORMS_KEY] = slots;
  else delete object.userData[INSTANCE_UNIFORMS_KEY];
}

/** Gives `object` the slots of `source` at each draw, for a draw that stands in for its source's. */
export function followInstanceUniforms(object: THREE.Object3D, source: THREE.Object3D): void {
  Object.defineProperty(object.userData, INSTANCE_UNIFORMS_KEY, {
    get: () => instanceUniformsOf(source),
    set: () => {},
    enumerable: true,
    configurable: true,
  });
}

/** @perFrame */
export function instanceUniformsOf(object: THREE.Object3D): InstanceSlots | null {
  const slots: unknown = object.userData[INSTANCE_UNIFORMS_KEY];
  return isInstanceSlots(slots) ? slots : null;
}

/**
 * The first slot of `object`'s instance uniforms, or -1 for an object with none.
 * @perFrame
 */
export const instanceUniformsLocationOf = (object: THREE.Object3D): number =>
  instanceUniformsOf(object)?.location ?? -1;

const isInstanceSlots = (value: unknown): value is InstanceSlots =>
  typeof value === 'object' && value !== null && 'location' in value;
