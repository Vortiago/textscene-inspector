import * as THREE from 'three';
import { depthCorrection, inverse, multiply } from '../../godot/math/projection.js';
import { uprightProjection } from '../pipeline/godotRows.js';
import type { SpatialScene } from './spatialBindings.js';

/** A scene with its Godot projection and the inverse, which four bindings read, and the pass of the draw. */
export interface SpatialFrame extends Pick<
  SpatialScene,
  | 'camera'
  | 'mainCamera'
  | 'time'
  | 'width'
  | 'height'
  | 'ambientLight'
  | 'emissiveExposure'
  | 'sky'
  | 'fog'
  | 'shadowCast'
  | 'shadowScreen'
  | 'shadowViewport'
  | 'roughnessLimiter'
> {
  readonly projection: THREE.Matrix4;
  readonly inverseProjection: THREE.Matrix4;
  /** Whether the material draws in Godot's alpha pass, whose scene data has no roughness limiter. */
  readonly isAlphaPass: boolean;
}

/**
 * `scene` with its Godot projection, for a draw in the alpha pass or not.
 * @perFrame
 */
export function spatialFrameOf(scene: SpatialScene, isAlphaPass: boolean): SpatialFrame {
  scene.camera.updateWorldMatrix(true, false);
  const { projection, inverseProjection } = projectionOf(scene);
  return {
    camera: scene.camera,
    mainCamera: scene.mainCamera,
    width: scene.width,
    height: scene.height,
    time: scene.time,
    ambientLight: scene.ambientLight,
    emissiveExposure: scene.emissiveExposure,
    sky: scene.sky,
    fog: scene.fog,
    shadowCast: scene.shadowCast,
    shadowScreen: scene.shadowScreen,
    shadowViewport: scene.shadowViewport,
    roughnessLimiter: scene.roughnessLimiter,
    projection,
    inverseProjection,
    isAlphaPass,
  };
}

/**
 * Y flipped, depth reversed into 0 to 1 (`render_scene_data_rd.cpp:82-85`); identity for a paraboloid.
 * @perFrame
 */
function projectionOf(scene: SpatialScene): Pick<SpatialFrame, 'projection' | 'inverseProjection'> {
  const isParaboloid = (scene.shadowCast?.paraboloidSide ?? 0) !== 0;
  const source = isParaboloid ? IDENTITY : uprightProjection(scene.camera, upright);
  if (lastProjection && source.equals(lastSource)) return lastProjection;
  lastSource.copy(source);
  const projection = multiply(DEPTH_CORRECTION, source.elements);
  lastProjection = {
    projection: new THREE.Matrix4().fromArray(projection),
    inverseProjection: new THREE.Matrix4().fromArray(inverse(projection)),
  };
  return lastProjection;
}

const IDENTITY = new THREE.Matrix4();
const DEPTH_CORRECTION = depthCorrection(true);
// projectionOf replaces this snapshot and its matrix pair when the source projection changes.
const lastSource = new THREE.Matrix4();
// A uniform keeps the matrix it received, so a new projection replaces both matrices together.
let lastProjection: Pick<SpatialFrame, 'projection' | 'inverseProjection'> | undefined;

/** Written only by `projectionOf`, which reads it at once. */
const upright = new THREE.Matrix4();
