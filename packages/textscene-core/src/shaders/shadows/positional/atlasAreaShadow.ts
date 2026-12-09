/**
 * An AreaLight3D's shadow as Godot 4.7.2 keeps it: one paraboloid facing the light's -Z, drawn
 * straight into one slot of the positional shadow atlas (`render_forward_clustered.cpp:2755-2768`).
 * three never draws it. The shadow pass's area step does (`areaShadowPass.ts`).
 * `positionalShadow.md` beside this file has the design.
 */

import * as THREE from 'three';
import {
  areaLightBounds,
  areaLightShadowCoverageRadius,
  areaLightShadowDepthScale,
  areaLightShadowFar,
  type AreaLightBox,
} from '../../../godot/rendering/lights/areaLightShadow.js';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { confineShadowScissor, type LightShadowInternals } from '../sharedAtlasShadow.js';
import { readLightPose, viewToLightPose } from './lightPose.js';
import { CasterVolume } from './casterVolume.js';
import { drawIntoAtlasSlot, positionalShadowAtlas } from './shadowAtlasTarget.js';
import { readIntensityThroughSlot, type ParaboloidShadow } from './slotOpacity.js';
import { ParaboloidCamera } from './paraboloidCamera.js';

/** The casters the paraboloid renders: those in the light's volume (`renderer_scene_cull.cpp:2599-2662`). */
class AreaShadowVolume extends CasterVolume {
  /** Sets the planes to the faces of `box`, a box in the space of `pose`. */
  enclose(box: AreaLightBox, pose: THREE.Matrix4): void {
    for (let axis = 0; axis < 3; axis++) {
      const [lower, upper] = [this.planes[axis * 2]!, this.planes[axis * 2 + 1]!];
      lower.normal.set(0, 0, 0).setComponent(axis, 1);
      lower.constant = -box.min[axis]!;
      upper.normal.set(0, 0, 0).setComponent(axis, -1);
      upper.constant = box.max[axis]!;
    }
    for (const plane of this.planes) plane.applyMatrix4(pose);
  }
}

type AreaShadowInternals = THREE.LightShadow<ParaboloidCamera> & LightShadowInternals;
const AreaShadowBase = THREE.LightShadow as unknown as new (camera: ParaboloidCamera) => AreaShadowInternals;

export class AtlasAreaShadow extends AreaShadowBase implements ParaboloidShadow {
  /** The light's slot in the atlas of the viewport that renders now, or null for none. */
  slot: PositionalShadowSlot | null = null;
  opacity = 1;
  /** `area_range`. */
  range = 0;
  /** `area_size`. */
  readonly size = new THREE.Vector2();
  /** The slot's rectangle in units of the slot, as three gives a viewport (r187 `WebGLShadowMap.js:347-352`). */
  private readonly slotViewport = new THREE.Vector4(0, 0, 1, 1);

  constructor() {
    super(new ParaboloidCamera());
    this.autoUpdate = false;
    this.map = positionalShadowAtlas();
    this._frustum = new AreaShadowVolume();
  }

  /** Draws into `slot` of the atlas from the next shadow pass on, or into nothing for null. */
  place(slot: PositionalShadowSlot | null): void {
    this.slot = slot;
    if (slot === null) return;
    drawIntoAtlasSlot(this, slot, this.slotViewport);
  }

  /** Sets the pose, the slot scissor and the casters before three draws (r187 `WebGLShadowMap.js:291`). */
  override updateMatrices(light: THREE.Object3D): void {
    this.fitCamera(light);
    (this._frustum as AreaShadowVolume).enclose(this.bounds(), this.camera.matrixWorld);
    confineShadowScissor(this, this.slotViewport);
  }

  /**
   * Writes the matrix from the space of `view` into the light's own, which Godot's lookup reads as
   * `shadow_matrix` (4.7.2 `light_storage.cpp:1196-1198`). It takes the pose the map renders from.
   */
  viewToLookup(view: THREE.Camera, target: THREE.Matrix4, light: THREE.Object3D): THREE.Matrix4 {
    return viewToLightPose(light, view, target);
  }

  /** Writes the slot as `atlas_rect`: its corner and side in units of the atlas, or null without one. */
  slotRect(target: THREE.Vector4): THREE.Vector4 | null {
    if (this.slot === null) return null;
    const atlasSize = positionalShadowAtlas().width;
    const { x, y, size } = this.slot;
    return target.set(x, y, size, size).divideScalar(atlasSize);
  }

  /** Lets go of the atlas, which other shadows share. */
  override dispose(): void {
    this.map = null;
  }

  /** The light's volume in its own space, which holds every caster the paraboloid renders. */
  bounds(): AreaLightBox {
    return areaLightBounds(this.range, this.size);
  }

  /** The distance the atlas projects onto the screen to choose the slot. */
  coverageRadius(): number {
    return areaLightShadowCoverageRadius(this.range, this.size);
  }

  /** The lookup's scale from a distance to the light to the depth the map holds. */
  depthScale(): number {
    return areaLightShadowDepthScale(this.range, this.size);
  }

  /** Puts the camera at the light's pose, with the far plane its range and size reach. */
  private fitCamera(light: THREE.Object3D): void {
    readLightPose(light, this.camera.position, this.camera.quaternion);
    this.camera.updateMatrixWorld();
    this.camera.far = areaLightShadowFar(this.range, this.size);
    this.camera.updateProjectionMatrix();
  }
}

readIntensityThroughSlot(AtlasAreaShadow);

/** A rect area light that casts its shadow through the atlas. */
export type AreaShadowLight = THREE.RectAreaLight & { shadow: AtlasAreaShadow };

/** @perFrame */
export function isAreaShadowLight(light: THREE.Light): light is AreaShadowLight {
  return (light as { shadow?: unknown }).shadow instanceof AtlasAreaShadow;
}
