import * as THREE from 'three';
import {
  FOG_VOLUME_DEFAULT_SHAPE,
  FOG_VOLUME_DEFAULT_SIZE,
  type FogVolumeShape,
} from '../../godot/rendering/environment/fogVolume.js';
import type { EnumValue } from '../../godot/classdb/enumNames.js';
import type { TranspiledFog } from '../../shaders/fog/transpileFog.js';

export class FogVolumeObject extends THREE.Object3D {
  readonly isFogVolume = true;
  readonly size = new THREE.Vector3(
    FOG_VOLUME_DEFAULT_SIZE.x,
    FOG_VOLUME_DEFAULT_SIZE.y,
    FOG_VOLUME_DEFAULT_SIZE.z
  );
  shape: EnumValue<typeof FogVolumeShape> | number = FOG_VOLUME_DEFAULT_SHAPE;
  /** Null while the shader loads, or for a fog shader the previewer does not run: the volume adds nothing. */
  fog: TranspiledFog | null = null;
  /** The values `fog`'s parameters took. A new object redraws the fog with the same `fog`. */
  fogValues: object | null = null;
}

export function isFogVolume(object: THREE.Object3D): object is FogVolumeObject {
  return (object as FogVolumeObject).isFogVolume === true;
}
