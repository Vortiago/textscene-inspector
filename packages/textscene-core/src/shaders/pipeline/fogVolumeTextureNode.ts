import * as THREE from 'three';
import { texture3D } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { readAsStored } from '../language/readAsStored.js';

/** The volume a program reads until the caller binds one, shared by every program and never freed. */
const NO_VOLUME = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);

/** The template's `volumetric_fog_texture`, read in Godot's top-first rows whether a pass or the CPU wrote it. */
export function fogVolumeTextureNode(): TextureNode {
  const volume = texture3D(NO_VOLUME);
  readAsStored(volume);
  return volume;
}
