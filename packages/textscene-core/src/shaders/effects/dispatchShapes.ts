import type * as THREE from 'three';
import type { BufferSize } from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type { StoredImage } from '../template/compute/tiledDispatch.js';

/** `compute_list_dispatch_threads` rounds each axis up to whole groups of 8. */
export const groupsOf = ({ width, height }: BufferSize): [number, number, number] => [
  Math.ceil(width / 8),
  Math.ceil(height / 8),
  1,
];

/** The whole of `target` as a dispatch's one image. */
export const imageOf = (target: THREE.WebGLRenderTarget): StoredImage => ({
  target,
  size: [target.width, target.height],
});
