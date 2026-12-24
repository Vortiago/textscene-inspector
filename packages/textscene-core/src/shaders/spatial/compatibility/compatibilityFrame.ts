import * as THREE from 'three';
import { compatibilityDepthCorrection } from '../../../godot/math/projection.js';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import type { DirectionalLight } from '../directionalLights.js';
import type { SpatialScene } from '../spatialBindings.js';
import { sunSlotOf } from './directionalPasses.js';
import { uprightProjection } from '../../pipeline/godotRows.js';
import { matrixResult } from '../../pipeline/matrixResult.js';

/** A scene as one Compatibility draw reads it: its projection and the slot of each sun. */
export interface CompatibilityFrame extends Pick<
  SpatialScene,
  | 'camera'
  | 'width'
  | 'height'
  | 'time'
  | 'hasEnvironment'
  | 'ambientLight'
  | 'sky'
  | 'emissiveExposure'
  | 'directionalShadowAtlas'
> {
  readonly projection: THREE.Matrix4;
  readonly inverseProjection: THREE.Matrix4;
  /** Each slot's sun: the base pass's from the start, the shadowed ones from the end. */
  readonly sunSlots: readonly (DirectionalLight | undefined)[];
  /** Each slot's sun direction in view space. */
  readonly viewDirections: readonly THREE.Vector3[];
  readonly baseSunCount: number;
  readonly shadowedSunCount: number;
}

/** Written by each `compatibilityFrame`, which the next draw overwrites. */
const sunSlots = new Array<DirectionalLight | undefined>(MAX_DIRECTIONAL_LIGHTS);
const viewDirections = Array.from({ length: MAX_DIRECTIONAL_LIGHTS }, () => new THREE.Vector3());
const viewBasis = new THREE.Matrix3();

const DEPTH_CORRECTION: Readonly<THREE.Matrix4> = new THREE.Matrix4().fromArray(
  compatibilityDepthCorrection(true)
);

/**
 * The suns of the light passes, in the order the passes add them (rasterizer_scene_gles3.cpp:1690-1708).
 * @perFrame
 */
export function shadowedSunsOf(suns: readonly DirectionalLight[]): DirectionalLight[] {
  const shadowed: DirectionalLight[] = [];
  const count = Math.min(suns.length, MAX_DIRECTIONAL_LIGHTS);
  for (let index = 0; index < count; index++) if (suns[index]!.shadow) shadowed.push(suns[index]!);
  return shadowed;
}

/** Written only by `compatibilityFrame`, which reads it at once. */
const upright = new THREE.Matrix4();

const projectionOf = matrixResult((source: THREE.Matrix4) => {
  const projection = DEPTH_CORRECTION.clone().multiply(source);
  return { projection, inverseProjection: projection.clone().invert() };
});

/**
 * `scene` with its suns in the slots `_setup_lights` gives them (`rasterizer_scene_gles3.cpp:1690-1708`).
 * @perFrame
 */
export function compatibilityFrame(scene: SpatialScene): CompatibilityFrame {
  scene.camera.updateWorldMatrix(true, false);
  const { projection, inverseProjection } = projectionOf(
    scene.camera,
    uprightProjection(scene.camera, upright)
  );
  sunSlots.fill(undefined);
  viewBasis.setFromMatrix4(scene.camera.matrixWorldInverse);
  let baseSunCount = 0;
  let shadowedCount = 0;
  const suns = scene.directionalLights;
  const count = Math.min(suns.length, MAX_DIRECTIONAL_LIGHTS);
  for (let index = 0; index < count; index++) {
    const sun = suns[index]!;
    const slot = sun.shadow ? sunSlotOf(shadowedCount++) : baseSunCount++;
    sunSlots[slot] = sun;
    viewDirections[slot]!.copy(sun.direction).applyMatrix3(viewBasis).normalize();
  }
  return {
    camera: scene.camera,
    width: scene.width,
    height: scene.height,
    time: scene.time,
    hasEnvironment: scene.hasEnvironment,
    ambientLight: scene.ambientLight,
    sky: scene.sky,
    emissiveExposure: scene.emissiveExposure,
    directionalShadowAtlas: scene.directionalShadowAtlas,
    projection,
    inverseProjection,
    sunSlots,
    viewDirections,
    baseSunCount,
    shadowedSunCount: shadowedCount,
  };
}
