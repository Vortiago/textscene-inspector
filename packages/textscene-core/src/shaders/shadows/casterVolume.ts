import * as THREE from 'three';
import { drawableLocalBox, type Drawable } from '../pipeline/drawable.js';
import { transformBox } from '../pipeline/transformBox.js';
import { LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { shadowPassHooks } from './shadowPassHooks.js';
import type { CasterPlanes } from './casterPlanes.js';

/** The owning node knows the bounds of the whole instance, including a custom box and its margin. */
export interface CasterBounds {
  worldBox?(target: THREE.Box3): void;
  readonly bounds?: { readonly currentWorldBox: THREE.Box3 | null; readonly hasSurface?: boolean };
}

const BOUNDS = Symbol('casterBounds');
interface Caster {
  readonly source: CasterBounds;
  pass: number;
  slots: number;
}
type CasterHook = THREE.Object3D['onBeforeShadow'] & { [BOUNDS]?: Caster };

/** A light can select several splits from the same box during one shadow pass. */
export interface CasterSplits {
  readonly pass: number;
  slotsFor(box: THREE.Box3): number;
}

/** The hook follows a surface onto each mesh or draw pass that represents the same node. */
export function setCasterBounds(hook: CasterHook, source: CasterBounds): void {
  if (source.worldBox) hook[BOUNDS] = { source, pass: 0, slots: 0 };
}

/** False excludes a measured caster. Null asks the caller to measure it. */
export type MeasuredCasterBox = THREE.Box3 | false | null;

/**
 * renderer_scene_cull.cpp:2405-2410
 * @perFrame
 */
export function measuredCasterBox(object: Drawable): MeasuredCasterBox {
  const bounds = (object.onBeforeShadow as CasterHook)[BOUNDS]?.source.bounds;
  const box = bounds?.currentWorldBox;
  if (!box) return null;
  return bounds.hasSurface === false ? false : box;
}

/**
 * True when the box covers the entire instance and can be shared across draws.
 * @canonical A shadow caster's world bounds, including its custom box and cull margin
 * @perFrame
 */
export function casterWorldBox(object: Drawable, target: THREE.Box3): boolean {
  const caster = (object.onBeforeShadow as CasterHook)[BOUNDS];
  if (caster?.source.worldBox) {
    caster.source.worldBox(target);
    if (!target.isEmpty()) return true;
  }
  transformBox(target.copy(drawableLocalBox(object)), object.matrixWorld);
  return false;
}

/** Not `camera.layers`, which three tests each caster's own layers against (r187 `WebGLShadowMap.js:293`). */
const CASTER_MASK_KEY = 'shadowCasterMask';

/**
 * @canonical Set the layers of the casters a shadow camera draws
 * @perFrame
 */
export function setShadowCameraMask(camera: THREE.Camera, mask: number): void {
  camera.userData[CASTER_MASK_KEY] = mask;
}

/**
 * The layers of the casters a shadow camera draws: every layer until a pass sets it.
 * @perFrame
 */
export function shadowCameraMask(camera: THREE.Camera): number {
  return camera.userData[CASTER_MASK_KEY] ?? LIGHT_3D_DEFAULTS.shadowCasterMask;
}

/** Written only by CasterVolume.intersectsObject. */
const casterBox = new THREE.Box3();

/** Caster planes tested on the instance's world box (`dynamic_bvh.h:137-177`). */
export class CasterVolume extends THREE.Frustum {
  /** The layers it draws, from {@link drawnCasterMask}. */
  mask: number = LIGHT_3D_DEFAULTS.shadowCasterMask;

  constructor(
    private readonly splits?: CasterSplits,
    private readonly bit = 1
  ) {
    super();
  }

  override intersectsObject(object: THREE.Object3D): boolean {
    const splits = this.splits;
    const caster = splits?.pass && (object.onBeforeShadow as CasterHook)[BOUNDS];
    if (caster && caster.pass === splits.pass) return (caster.slots & this.bit) !== 0;
    if (!(this.mask & (shadowPassHooks().layers?.(object) ?? object.layers.mask))) return false;
    const shared = casterWorldBox(object as Drawable, casterBox);
    if (!caster || !shared) return this.intersectsBox(casterBox);
    caster.slots = splits.slotsFor(casterBox);
    caster.pass = splits.pass;
    return (caster.slots & this.bit) !== 0;
  }
}

/** renderer_scene_cull.cpp:2405-2410, :2488-2493, :2556-2561 */
export class PositionalCasterVolume extends CasterVolume {
  tight: CasterPlanes | null = null;

  override intersectsBox(box: THREE.Box3): boolean {
    return super.intersectsBox(box) && (!this.tight || this.tight.holds(box));
  }
}
