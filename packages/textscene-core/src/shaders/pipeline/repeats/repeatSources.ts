import type * as THREE from 'three';

/** The render passes whose draws repeat: a shadow pass picks its own LOD and cull. */
export type RepeatPass = 'colour' | 'shadow';

/** What a geometry instance tells the repeat rule about its draws in the render under way. */
export interface RepeatInstance {
  /** False for a draw its hooks skip in `pass`, which Godot's cull leaves out of the render list. */
  isDrawn(pass: RepeatPass, isOrthographic: boolean): boolean;
  /** 0 for the full surface, else the LOD's index in its table plus 1. */
  lodIndex(
    pass: RepeatPass,
    geometry: THREE.BufferGeometry,
    group: THREE.GeometryGroup | null,
    width: number
  ): number;
}

/** The bits of a draw's program that Godot keys its sort on: lightmap, projector, soft shadow. */
export type RepeatFlags = number;

/** What a material tells the repeat rule: how many instances a draw holds, and each draw's flags. */
export interface RepeatMaterial {
  /** The instances one draw of the material reads; 1 for a template that repeats nothing. */
  readonly capacity: number;
  flagsOf(object: THREE.Object3D, scene: THREE.Scene): RepeatFlags;
}

type RenderHook = THREE.Object3D['onBeforeRender'];

/** Written only by `setRepeatInstance`. A map: a symbol read across many hook functions is slow. */
// eslint-disable-next-line no-restricted-syntax -- `setRepeatInstance` writes it, so no read builds a value and perObject does not fit.
const instances = new WeakMap<RenderHook, RepeatInstance>();

/** Written only by `setRepeatMaterial`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setRepeatMaterial` writes it, so no read builds a value and perObject does not fit.
const materials = new WeakMap<THREE.Material, RepeatMaterial>();

/** The instance follows its hook onto each mesh that draws a surface of the same node. */
export function setRepeatInstance(hook: RenderHook, instance: RepeatInstance): void {
  instances.set(hook, instance);
}

/**
 * The instance whose hooks `object` draws with, or none: a draw without one never repeats.
 * @perFrame
 */
export function repeatInstanceOf(object: THREE.Object3D): RepeatInstance | undefined {
  return instances.get(object.onBeforeRender);
}

export function setRepeatMaterial(material: THREE.Material, repeat: RepeatMaterial): void {
  materials.set(material, repeat);
}

/**
 * The material's repeat, or none for a material whose draws never repeat.
 * @perFrame
 */
export function repeatMaterialOf(material: THREE.Material): RepeatMaterial | undefined {
  const repeat = materials.get(material);
  return repeat && repeat.capacity > 1 ? repeat : undefined;
}
