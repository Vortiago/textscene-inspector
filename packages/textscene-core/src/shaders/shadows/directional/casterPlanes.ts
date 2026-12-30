import * as THREE from 'three';
import { basisOrthonormalize, basisSetColumn, type MutableBasis } from '../../../godot/math/basis.js';
import { vector3NormalizeInto } from '../../../godot/math/vector.js';
import { LightAxes } from './fitDirectionalShadowBox.js';
import { CasterPlanes, outsidePlane, type ShadowView } from '../casterPlanes.js';
import { DIRECTIONAL_SHADOW_MAX_SPLITS } from '../../../godot/rendering/lights/directionalShadow.js';
import { CasterVolume, type CasterSplits } from '../casterVolume.js';

/** Scratch for one light's culling direction. */
const basis: MutableBasis = [0, 0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Scale removal can tip a parallel edge in real_t (light_3d.cpp:497, rendering_light_culler.cpp:109-110).
 * @perFrame
 */
function faceLight(axes: LightAxes, towardLight: THREE.Vector3): void {
  basisSetColumn(basis, 0, axes.x);
  basisSetColumn(basis, 1, axes.y);
  basisSetColumn(basis, 2, axes.z);
  for (let i = 0; i < basis.length; i++) basis[i] = Math.fround(basis[i]!);
  basisOrthonormalize(basis);
  vector3NormalizeInto(towardLight, basis[2], basis[5], basis[8]);
}

/** Each light and viewport starts a different pass. The instance retains no light or viewport. */
let nextPass = 0;

/** The camera volume extended towards a directional light (rendering_light_culler.cpp:231-314). */
export class DirectionalCasterCull implements CasterSplits {
  readonly splits = Array.from(
    { length: DIRECTIONAL_SHADOW_MAX_SPLITS },
    (_, i) => new DirectionalCasterVolume(this, i)
  );
  pass = 0;
  private splitCount = 0;
  private readonly planes = new CasterPlanes();
  private readonly axes = new LightAxes();
  private readonly towardLight = new THREE.Vector3();

  /** three walks all slots synchronously after updateMatrices (WebGLShadowMap.js:291-358). */
  beginPass(splitCount: number): void {
    this.pass = splitCount > 1 ? ++nextPass : 0;
    this.splitCount = splitCount;
  }

  /** A placed instance needs its world box and the common planes just once per light. */
  slotsFor(box: THREE.Box3): number {
    if (!this.holds(box)) return 0;
    let slots = 0;
    for (let i = 0; i < this.splitCount; i++) {
      if (this.splits[i]!.holdsSplit(box)) slots |= 1 << i;
    }
    return slots;
  }

  /** @perFrame */
  set(view: ShadowView | null, axes: LightAxes, mask: number): void {
    this.pass = 0;
    for (let i = 0; i < this.splits.length; i++) this.splits[i]!.mask = mask;
    const { x, y, z } = this.axes;
    if (view && !(x.equals(axes.x) && y.equals(axes.y) && z.equals(axes.z))) {
      x.copy(axes.x);
      y.copy(axes.y);
      z.copy(axes.z);
      faceLight(axes, this.towardLight);
    }
    this.planes.set(view, this.towardLight, true);
  }

  holds(box: THREE.Box3): boolean {
    return this.planes.holds(box);
  }
}

/** Each split tests the same light volume, then its own stricter planes (renderer_scene_cull.h:210-225). */
class DirectionalCasterVolume extends CasterVolume {
  constructor(
    private readonly cull: DirectionalCasterCull,
    slot: number
  ) {
    super(cull, 1 << slot);
  }

  /** @perFrame */
  holdsSplit(box: THREE.Box3): boolean {
    for (let i = 0; i < this.planes.length; i++)
      if (outsidePlane(this.planes[i]!, box, 'strict')) return false;
    return true;
  }

  override intersectsBox(box: THREE.Box3): boolean {
    return this.holdsSplit(box) && this.cull.holds(box);
  }
}
