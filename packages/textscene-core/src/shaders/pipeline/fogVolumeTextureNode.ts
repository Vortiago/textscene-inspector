import * as THREE from 'three';
import { texture3D } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';

/** The volume a program reads until the caller binds one, shared by every program and never freed. */
const NO_VOLUME = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);

/** The template's `volumetric_fog_texture`, which the caller binds to a volume a GL pass wrote. */
export function fogVolumeTextureNode(): TextureNode {
  return texture3D(NO_VOLUME);
}
