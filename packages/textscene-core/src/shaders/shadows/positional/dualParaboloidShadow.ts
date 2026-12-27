import * as THREE from 'three';
import {
  dualParaboloidRect,
  type DUAL_PARABOLOID_PASSES,
  type PositionalShadowSlot,
} from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import {
  DUAL_PARABOLOID_SIDES,
  DUAL_PARABOLOID_CULL_PLANES,
} from '../../../godot/rendering/lights/positionalShadow.js';
import { confineShadowScissor, type LightShadowInternals } from '../sharedAtlasShadow.js';
import { readLightPose } from './lightPose.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';
import { ParaboloidCamera } from './paraboloidCamera.js';
import { updateShadowProjection } from '../shadowProjection.js';
import { PositionalCasterVolume } from '../casterVolume.js';

type Pass = (typeof DUAL_PARABOLOID_PASSES)[number];

type HalfInternals = THREE.LightShadow<ParaboloidCamera> & LightShadowInternals;
const HalfBase = THREE.LightShadow as unknown as new (camera: ParaboloidCamera) => HalfInternals;

/** One Dual Paraboloid pass into its atlas square (`render_forward_clustered.cpp:2696-2707`). */
export class ParaboloidHalf extends HalfBase {
  private readonly rect = { x: 0, y: 0, size: 0 };
  readonly side: (typeof DUAL_PARABOLOID_SIDES)[number];

  constructor(readonly pass: Pass) {
    super(new ParaboloidCamera());
    this.side = DUAL_PARABOLOID_SIDES[pass];
    this.autoUpdate = false;
    this._frustum = new PositionalCasterVolume();
  }

  /** A one-texel map size gives the viewport in texels (r187 `WebGLShadowMap.js:172-176`). */
  place(slot: PositionalShadowSlot): void {
    this.map = positionalShadowAtlas();
    const atlasSize = this.map.width;
    this.mapSize.set(1, 1);
    this._frameExtents.set(atlasSize, atlasSize);
    const { x, y, size } = dualParaboloidRect(slot, this.pass, this.rect);
    this._viewports[0]!.set(x, y, size, size);
  }

  /**
   * Sets the pose, the scissor and the casters before three draws (r187 `WebGLShadowMap.js:291`).
   * @perFrame
   */
  override updateMatrices(standIn: THREE.Object3D): void {
    const { light } = standIn as ParaboloidHalfLight;
    readLightPose(light, this.camera.position, this.camera.quaternion);
    this.camera.updateMatrixWorld();
    this.camera.far = light.distance;
    updateShadowProjection(this.camera);
    holdCasters(this._frustum, light.distance, this.pass, this.camera.matrixWorld);
    confineShadowScissor(this, this._viewports[0]!);
  }

  /** Lets go of the atlas, which other shadows share. */
  override dispose(): void {
    this.map = null;
  }
}

/** The light three's pass draws a {@link ParaboloidHalf} for: no point light, so no cube. */
export class ParaboloidHalfLight extends THREE.Light {
  constructor(
    readonly light: THREE.PointLight,
    readonly shadow: ParaboloidHalf
  ) {
    super();
    this.castShadow = true;
  }
}

/** The pass's planes, as three's frustum holds them: each normal points inside. */
function holdCasters(frustum: THREE.Frustum, range: number, pass: Pass, pose: THREE.Matrix4): void {
  const planes = DUAL_PARABOLOID_CULL_PLANES[pass];
  for (let index = 0; index < planes.length; index++) {
    const face = planes[index]!;
    const plane = frustum.planes[index]!;
    plane.normal.set(-face[0], -face[1], -face[2]);
    plane.constant = face[3] * range;
    plane.applyMatrix4(pose);
  }
}
