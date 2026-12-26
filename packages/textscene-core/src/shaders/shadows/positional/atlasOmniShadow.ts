import * as THREE from 'three';
import type { PointLightShadow } from 'three/src/lights/PointLightShadow.js';
import {
  DUAL_PARABOLOID_PASSES,
  omniShadowCubeSize,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { viewToLightPose } from './lightPose.js';
import { PositionalCasterVolume } from '../casterVolume.js';
import type { LightShadowInternals } from '../sharedAtlasShadow.js';
import { OmniCubeCamera } from './omniCubeCamera.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';
import { readIntensityThroughSlot, type ParaboloidShadow } from './slotOpacity.js';
import { ParaboloidHalf, ParaboloidHalfLight } from './dualParaboloidShadow.js';

/** three exports no `PointLightShadow` class, so it comes from a point light's own shadow. */
const ThreePointLightShadow = new THREE.PointLight().shadow.constructor as new () => PointLightShadow &
  LightShadowInternals;

export class AtlasOmniShadow extends ThreePointLightShadow implements ParaboloidShadow {
  /** The light's slot in the atlas of the viewport that renders now, or null for none. */
  slot: PositionalShadowSlot | null = null;
  opacity = 1;

  /** The stand-ins the shadow pass draws the two paraboloids for in Dual Paraboloid mode, else null. */
  halfLights: readonly ParaboloidHalfLight[] | null = null;

  declare camera: OmniCubeCamera;

  constructor() {
    super();
    this._frustum = new PositionalCasterVolume();
    const { fov, aspect, near, far } = this.camera;
    this.camera = new OmniCubeCamera(fov, aspect, near, far);
  }

  /** `LightShadow.copy` clones the source's camera, which would drop the turning one. */
  override copy(source: THREE.LightShadow): this {
    const camera = this.camera;
    super.copy(source);
    this.camera = camera.copy(source.camera as THREE.PerspectiveCamera);
    return this;
  }

  /**
   * render_forward_clustered.cpp:2679
   * @perFrame
   */
  setShadowMode(light: THREE.PointLight, isDualParaboloid: boolean): void {
    this.camera.light = light;
    if (!isDualParaboloid) {
      this.halfLights = null;
      return;
    }
    this.halfLights ??= makeHalfLights(light);
    this.map?.dispose();
    this.map = null;
  }

  /** Takes `slot`; null keeps the cube, and three renders none. */
  place(slot: PositionalShadowSlot | null): void {
    this.slot = slot;
    if (this.halfLights) {
      this.autoUpdate = false;
      if (slot !== null)
        for (let pass = 0; pass < this.halfLights.length; pass++) this.halfLights[pass]!.shadow.place(slot);
      return;
    }
    this.autoUpdate = slot !== null;
    if (slot !== null) this.fitCube(omniShadowCubeSize(slot.size));
  }

  /** The copy reads depth unfiltered and uncompared (OpenGL ES 3.0 §3.8.13), unlike three's cube. */
  fitCube(faceSize: number): void {
    this.mapSize.set(faceSize, faceSize);
    if (
      this.map instanceof THREE.WebGLCubeRenderTarget &&
      this.map.width === faceSize &&
      isReadable(this.map)
    ) {
      return;
    }
    this.map?.dispose();
    const cube = new THREE.WebGLCubeRenderTarget(faceSize);
    const depth = new THREE.CubeDepthTexture(faceSize, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.compareFunction = null;
    depth.minFilter = THREE.NearestFilter;
    depth.magFilter = THREE.NearestFilter;
    // three's types want a 2D depth texture, its renderer takes a cube one (r187 `WebGLShadowMap.js:249`).
    cube.depthTexture = depth as unknown as THREE.DepthTexture;
    this.map = cube;
  }

  /** Writes the matrix from the space of `view` into the light's own, without its scale. */
  viewToLookup(view: THREE.Camera, target: THREE.Matrix4, light: THREE.Object3D): THREE.Matrix4 {
    return viewToLightPose(light, view, target);
  }

  /** The first paraboloid's corner and step to the second, in atlas units (`light_storage.cpp:981-1003`). */
  slotRect(target: THREE.Vector4): THREE.Vector4 | null {
    const slot = this.slot;
    if (!slot?.paraboloidStep) return null;
    const atlasSize = positionalShadowAtlas().width;
    const step = slot.paraboloidStep;
    return target.set(
      slot.x / atlasSize,
      slot.y / atlasSize,
      (step[0] * slot.size) / atlasSize,
      (step[1] * slot.size) / atlasSize
    );
  }

  /** Frees the cube. */
  override dispose(): void {
    this.map?.dispose();
    this.map = null;
  }
}

/** @notPerFrame the light makes its halves once when it enters Dual Paraboloid mode */
function makeHalfLights(light: THREE.PointLight): ParaboloidHalfLight[] {
  return DUAL_PARABOLOID_PASSES.map((pass) => new ParaboloidHalfLight(light, new ParaboloidHalf(pass)));
}

readIntensityThroughSlot(AtlasOmniShadow);

function isReadable(cube: THREE.WebGLCubeRenderTarget): boolean {
  return cube.depthTexture?.compareFunction === null;
}
