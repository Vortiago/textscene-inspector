/**
 * An omni light's shadow as Godot keeps it in its default Cube mode: three renders a cube, and the
 * shadow pass copies the cube into two paraboloids in neighbouring slots of the positional shadow
 * atlas (`render_forward_clustered.cpp:2676-2695`, `:2722-2738`). `positionalShadow.md` beside this
 * file has the design.
 */

import * as THREE from 'three';
import type { PointLightShadow } from 'three/src/lights/PointLightShadow.js';
import {
  DUAL_PARABOLOID_PASSES,
  omniShadowCubeSize,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { lightPoseMatrix, viewToLightPose } from './lightPose.js';
import { OmniCubeCamera } from './omniCubeCamera.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';
import { readIntensityThroughSlot, type ParaboloidShadow } from './slotOpacity.js';
import { ParaboloidHalf, ParaboloidHalfLight } from './dualParaboloidShadow.js';

/** three exports no `PointLightShadow` class, so it comes from a point light's own shadow. */
const ThreePointLightShadow = new THREE.PointLight().shadow.constructor as new () => PointLightShadow;

/** Written only by `writeLookupMatrix`, and valid only inside that call. */
const scratchRect = new THREE.Vector4();

export class AtlasOmniShadow extends ThreePointLightShadow implements ParaboloidShadow {
  /** The light's slot in the atlas of the viewport that renders now, or null for none. */
  slot: PositionalShadowSlot | null = null;
  opacity = 1;

  /** The stand-ins the shadow pass draws the two paraboloids for in Dual Paraboloid mode, else null. */
  halfLights: readonly ParaboloidHalfLight[] | null = null;

  declare camera: OmniCubeCamera;

  constructor() {
    super();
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

  /** Dual Paraboloid draws both halves, Cube mode a cube (`render_forward_clustered.cpp:2679`). */
  setShadowMode(light: THREE.PointLight, isDualParaboloid: boolean): void {
    this.camera.light = light;
    if (!isDualParaboloid) {
      this.halfLights = null;
      return;
    }
    this.halfLights ??= DUAL_PARABOLOID_PASSES.map(
      (pass) => new ParaboloidHalfLight(light, new ParaboloidHalf(pass))
    );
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

  /**
   * Gives the shadow a cube of `faceSize` texels a side. The copy reads its depth at each texel,
   * which a depth texture allows only unfiltered and uncompared (OpenGL ES 3.0 §3.8.13), so three's
   * own cube, which compares, does not serve. three builds a map only for a shadow that has none
   * (r187 `WebGLShadowMap.js:203`), and never resizes a cube (`:281`).
   */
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
    // three's types give a cube target a 2D depth texture, where its renderer takes a cube one
    // (r187 `WebGLShadowMap.js:249`).
    cube.depthTexture = depth as unknown as THREE.DepthTexture;
    this.map = cube;
  }

  /** Writes the matrix from the space of `view` into the light's own, without its scale. */
  viewToLookup(view: THREE.Camera, target: THREE.Matrix4, light: THREE.Object3D): THREE.Matrix4 {
    return viewToLightPose(light, view, target);
  }

  /**
   * Writes `pointShadowMatrix`: Godot's world-to-light transform (`light_storage.cpp:989-991`) above,
   * and in the bottom row, which a light-space position never needs, the paraboloids' rect. three
   * overwrites it in its pass (r187 `WebGLShadowMap.js:322`), so the shadow pass writes it after.
   */
  writeLookupMatrix(light: THREE.Object3D): void {
    lightPoseMatrix(light, this.matrix).invert();
    const rect = this.slotRect(scratchRect);
    if (!rect) return;
    const e = this.matrix.elements;
    e[3] = rect.x;
    e[7] = rect.y;
    e[11] = rect.z;
    e[15] = rect.w;
  }

  /**
   * The first paraboloid's corner and the step to the second, in units of the atlas texture
   * (`light_storage.cpp:981-984`, `:1002-1003`), written into `target`. Null without a slot.
   */
  slotRect(target: THREE.Vector4): THREE.Vector4 | null {
    const slot = this.slot;
    if (!slot?.paraboloidStep) return null;
    const atlasSize = positionalShadowAtlas().width;
    const [stepX, stepY] = slot.paraboloidStep;
    return target.set(
      slot.x / atlasSize,
      slot.y / atlasSize,
      (stepX * slot.size) / atlasSize,
      (stepY * slot.size) / atlasSize
    );
  }

  /** Frees the cube. */
  override dispose(): void {
    this.map?.dispose();
    this.map = null;
  }
}

readIntensityThroughSlot(AtlasOmniShadow);

function isReadable(cube: THREE.WebGLCubeRenderTarget): boolean {
  return cube.depthTexture?.compareFunction === null;
}
