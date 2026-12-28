import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { ScenePass } from '../../pipeline/scenePass.js';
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
  | 'directionalLights'
> {
  readonly projection: THREE.Matrix4;
  readonly inverseProjection: THREE.Matrix4;
  /** Slots count from the start for the base pass and from the end for shadowed suns. */
  readonly sunIndices: Int32Array;
  /** The revision of this set of slots. A new scene or view replaces its directions and shadow inputs. */
  readonly revision: number;
  /** Each slot's sun direction in view space. */
  readonly viewDirections: readonly THREE.Vector3[];
  readonly baseSunCount: number;
  readonly shadowedSunCount: number;
}

// A slot can outlive the scene. Keep only indices in it so a retired light can release its scene.
/** @perFrame */
export function sunAt(frame: CompatibilityFrame, slot: number): DirectionalLight | undefined {
  const index = frame.sunIndices[slot]!;
  return index < 0 ? undefined : frame.directionalLights[index];
}

// The base draw and each later light pass read the same directions through a nested render.
const sunsOf = perObject((_slot: object) => ({
  revision: 0,
  sunIndices: new Int32Array(MAX_DIRECTIONAL_LIGHTS),
  viewDirections: Array.from({ length: MAX_DIRECTIONAL_LIGHTS }, () => new THREE.Vector3()),
}));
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
export function compatibilityFrame(
  scene: SpatialScene,
  pass?: ScenePass,
  owner: object = scene
): CompatibilityFrame {
  if (!pass) return readFrame(scene, owner);
  const held = frameOf(pass);
  if (held.scene !== scene) {
    held.frame = readFrame(scene, pass.slot);
    held.scene = scene;
  }
  return held.frame!;
}

const frameOf = perObject((_pass: ScenePass) => ({
  scene: null as SpatialScene | null,
  frame: null as CompatibilityFrame | null,
}));

/** @perFrame */
function readFrame(scene: SpatialScene, owner: object): CompatibilityFrame {
  scene.camera.updateWorldMatrix(true, false);
  const { projection, inverseProjection } = projectionOf(
    scene.camera,
    uprightProjection(scene.camera, upright)
  );
  const slots = sunsOf(owner);
  const { sunIndices, viewDirections } = slots;
  sunIndices.fill(-1);
  viewBasis.setFromMatrix4(scene.camera.matrixWorldInverse);
  let baseSunCount = 0;
  let shadowedCount = 0;
  const suns = scene.directionalLights;
  const count = Math.min(suns.length, MAX_DIRECTIONAL_LIGHTS);
  for (let index = 0; index < count; index++) {
    const sun = suns[index]!;
    const slot = sun.shadow ? sunSlotOf(shadowedCount++) : baseSunCount++;
    sunIndices[slot] = index;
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
    directionalLights: suns,
    sunIndices,
    revision: ++slots.revision,
    viewDirections,
    baseSunCount,
    shadowedSunCount: shadowedCount,
  };
}
