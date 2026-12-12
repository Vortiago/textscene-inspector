import * as THREE from 'three';

/** A froxel volume: `RGBA16F`, read through Godot's linear clamped sampler (`fog.cpp:463-485`). */
export function froxelTarget(name: string): THREE.WebGL3DRenderTarget {
  const target = new THREE.WebGL3DRenderTarget(1, 1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  target.texture.name = name;
  return target;
}
