import * as THREE from 'three';
import type { FogSceneParams } from './fogDensityMaps.js';

/** The `VolumeUBO` a view writes each frame. */
export type HeldFogSceneParams = { -readonly [Field in keyof FogSceneParams]: FogSceneParams[Field] };

/** A `VolumeUBO` for a view to write each frame. */
export function fogSceneParams(): HeldFogSceneParams {
  return {
    fog_frustum_size_begin: new THREE.Vector2(),
    fog_frustum_size_end: new THREE.Vector2(),
    fog_frustum_end: 0,
    z_near: 0,
    z_far: 0,
    time: 0,
    fog_volume_size: new THREE.Vector3(),
    use_temporal_reprojection: false,
    temporal_frame: 0,
    detail_spread: 1,
    temporal_blend: 0,
    to_prev_view: new THREE.Matrix4(),
    transform: new THREE.Matrix4(),
  };
}
