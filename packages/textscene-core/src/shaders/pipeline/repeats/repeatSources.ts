import type * as THREE from 'three';
import type { InstanceSorting } from '../../../godot/rendering/sortDepth.js';

/** What a geometry instance tells the draw pipeline about its draws in the render under way. */
export interface RepeatInstance {
  /** False for a draw its hooks skip, which Godot's cull leaves out of the render list. */
  isDrawn(): boolean;
  /** True for the hooks every unranged draw shares, where each draw is an instance of its own. */
  readonly isShared?: boolean;
  /** 0 for the full surface, else the LOD's index in its table plus 1. */
  lodIndex(geometry: THREE.BufferGeometry, group: THREE.GeometryGroup | null, width: number): number;
  /** Writes the instance's world box (render_forward_clustered.cpp:944-956), or an empty box for none. */
  worldBox(target: THREE.Box3): void;
  /** True when the scene cull already merged posed surfaces, overrides and margins in worldBox. */
  readonly worldBoxIncludesPose?: boolean;
  /** Turns the world box of a skinned draw's pose into the instance's. Left out, the pose's stands. */
  boundPose?(target: THREE.Box3): void;
  /** The objects that each draw a surface of the instance. None where one object draws them all. */
  drawnSurfaces?(): readonly THREE.Object3D[] | undefined;
  /** The instance's `sorting_offset` and `sorting_use_aabb_center`. Left out, Godot's defaults. */
  sorting?(): InstanceSorting;
  /** Writes the node's world transform. False, or left out, where the drawn object's pose is the node's. */
  nodeMatrixWorld?(target: THREE.Matrix4): boolean;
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

/**
 * Writes the box of the whole instance `object` draws a surface of. False for one with no box.
 * @canonical The world box of a draw's whole instance
 * @perFrame
 */
export function instanceWorldBox(object: THREE.Object3D, target: THREE.Box3): boolean {
  const instance = repeatInstanceOf(object);
  instance?.worldBox(target);
  return instance !== undefined && !target.isEmpty();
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
