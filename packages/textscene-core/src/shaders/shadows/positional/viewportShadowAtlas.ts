/**
 * One viewport's positional shadow atlas: the slots Godot's atlas gives its lights, laid out in the
 * shared atlas texture (`shadowAtlasTarget.ts`), and the cube each omni light renders for that
 * viewport. A light two viewports render holds a cube for each, as Godot holds a slot in each atlas.
 * One cube per light would reallocate whenever the two slots differ.
 */

import type * as THREE from 'three';
import {
  PositionalShadowAtlas,
  type PositionalShadowAtlasSettings,
  type PositionalShadowRequest,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { ROOT_POSITIONAL_SHADOW_ATLAS } from '../../../godot/scene/viewport.js';
import { holdPositionalShadowAtlas, releasePositionalShadowAtlas } from './shadowAtlasTarget.js';
import type { AreaShadowLight } from './atlasAreaShadow.js';

/** An omni, spot or area light. */
export type PositionalLight = THREE.PointLight | THREE.SpotLight | AreaShadowLight;

/** The cube three renders an omni light's shadow into. */
type ShadowMap = NonNullable<THREE.LightShadow['map']>;

/** While this viewport is bound, the light's shadow holds its cube directly. */
interface ViewportCube {
  parked: ShadowMap | null;
  retained: boolean;
}

/** Written only by `ViewportShadowAtlas.bindShadow`. Cleared for a shadow when its atlas is disposed. */
// eslint-disable-next-line no-restricted-syntax -- ViewportShadowAtlas.bindShadow writes an entry from outside, and dispose deletes it
const boundAtlas = new WeakMap<THREE.LightShadow, ViewportShadowAtlas>();

export class ViewportShadowAtlas {
  private readonly slots: PositionalShadowAtlas<PositionalLight>;
  private readonly cubes = new Map<THREE.LightShadow, ViewportCube>();
  private isHoldingTexture = false;

  /** The root viewport's atlas at the project defaults when `settings` is left out. */
  constructor(settings: PositionalShadowAtlasSettings = ROOT_POSITIONAL_SHADOW_ATLAS) {
    this.slots = new PositionalShadowAtlas(settings);
  }

  /** One render's allocation, in Godot's order (`PositionalShadowAtlas.allocate`). */
  allocate(requests: readonly PositionalShadowRequest<PositionalLight>[], tickMsec: number): void {
    this.slots.allocate(requests, tickMsec);
    // Godot allocates an atlas only in a shadow pass (`render_forward_clustered.cpp:2650`).
    if (this.isHoldingTexture || this.slots.ownersHoldingSlots().next().done) return;
    holdPositionalShadowAtlas(this, this.slots.size);
    this.isHoldingTexture = true;
  }

  /** The slot the light holds, or null when it holds none. */
  slot(light: PositionalLight): PositionalShadowSlot | null {
    return this.slots.slot(light);
  }

  /**
   * Gives an omni light's shadow the cube it rendered last for this viewport, and parks the cube it
   * holds for the viewport that rendered it before. A cube made before any viewport bound it stays.
   */
  bindShadow(shadow: THREE.LightShadow): void {
    const current = boundAtlas.get(shadow);
    if (current === this) return;
    let cube = this.cubes.get(shadow);
    if (!cube) this.cubes.set(shadow, (cube = { parked: null, retained: false }));
    if (current) {
      current.cubes.get(shadow)!.parked = shadow.map;
      shadow.map = cube.parked;
    } else if (cube.parked && cube.parked !== shadow.map) {
      // The previous viewport was disposed, so this one adopts the map the light still holds.
      cube.parked.dispose();
    }
    cube.parked = null;
    boundAtlas.set(shadow, this);
  }

  /**
   * Frees the slot and the parked cube of every light that left the scene. A bound cube stays with its
   * light, which disposes it when it unmounts.
   */
  retain(lights: ReadonlySet<PositionalLight>): void {
    for (const owner of this.slots.ownersHoldingSlots()) {
      if (!lights.has(owner)) this.slots.release(owner);
    }
    if (!this.cubes.size) return;
    lights.forEach(this.markCube, this);
    this.cubes.forEach(this.releaseUnmarked, this);
  }

  /**
   * Disposes every parked cube and lets go of the atlas texture. A bound cube stays with its light, and
   * the next viewport adopts it.
   */
  dispose(): void {
    this.cubes.forEach(this.release, this);
    releasePositionalShadowAtlas(this);
    this.isHoldingTexture = false;
  }

  /** @perFrame */
  private markCube(light: PositionalLight): void {
    const cube = this.cubes.get(light.shadow);
    if (cube) cube.retained = true;
  }

  /** @perFrame */
  private releaseUnmarked(cube: ViewportCube, shadow: THREE.LightShadow): void {
    if (cube.retained) cube.retained = false;
    else this.release(cube, shadow);
  }

  private release(cube: ViewportCube, shadow: THREE.LightShadow): void {
    this.cubes.delete(shadow);
    if (boundAtlas.get(shadow) === this) boundAtlas.delete(shadow);
    cube.parked?.dispose();
  }
}
