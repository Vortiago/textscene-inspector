import * as THREE from 'three';
import { texture3D } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { readAsStored } from '../language/readAsStored.js';

/** A volume of no fog, which a program reads until the caller binds one. Shared and never freed. */
export const EMPTY_FOG_VOLUME = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);

/** The template's `volumetric_fog_texture`, read in Godot's top-first rows from a pass or the CPU. */
export function fogVolumeTextureNode(): TextureNode {
  const volume = texture3D(EMPTY_FOG_VOLUME);
  readAsStored(volume);
  return volume;
}
