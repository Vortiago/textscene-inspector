import * as THREE from 'three';
import { drawableLocalBox, type Drawable } from '../pipeline/drawable.js';
import { transformBox } from '../pipeline/transformBox.js';

/** The owning node knows the bounds of the whole instance, including a custom box and its margin. */
export interface CasterBounds {
  worldBox?(target: THREE.Box3): void;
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

/** Written only by `CasterVolume.intersectsObject`, and valid only inside that call. */
const casterBox = new THREE.Box3();

/** Caster planes tested on the instance's world box (`dynamic_bvh.h:137-177`). */
export class CasterVolume extends THREE.Frustum {
  constructor(
    private readonly splits?: CasterSplits,
    private readonly bit = 1
  ) {
    super();
  }

  override intersectsObject(object: THREE.Object3D): boolean {
    const caster = (object.onBeforeShadow as CasterHook)[BOUNDS];
    if (caster?.source.worldBox) {
      const splits = this.splits;
      if (splits?.pass && caster.pass === splits.pass) return (caster.slots & this.bit) !== 0;
      caster.source.worldBox(casterBox);
      if (!casterBox.isEmpty()) {
        if (!splits?.pass) return this.intersectsBox(casterBox);
        caster.slots = splits.slotsFor(casterBox);
        caster.pass = splits.pass;
        return (caster.slots & this.bit) !== 0;
      }
    }
    // A standalone three surface or a node still waiting for its placement uses the draw's bounds.
    transformBox(casterBox.copy(drawableLocalBox(object as Drawable)), object.matrixWorld);
    return this.intersectsBox(casterBox);
  }
}
