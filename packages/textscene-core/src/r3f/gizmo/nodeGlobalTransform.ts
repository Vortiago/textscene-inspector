import type * as THREE from 'three';
import { multiplyTransform3D, storedTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import { vector3Scaled } from '../../godot/math/vector.js';
import { placedMeshPose } from '../../resources/formats/glb/skinnedMeshSpace.js';
import { matrixToTransform3D, realGlobalTransform3D } from '../nodeTreeTransforms.js';

// node_3d.cpp:655-660
/**
 * The global transform of the node `object` stands for. Each world matrix above it must be current.
 * @perFrame
 */
export function nodeGlobalTransform3D(object: THREE.Object3D, basisScale: number): Transform3D {
  const mesh = placedMeshPose(object);
  const global = mesh
    ? multiplyTransform3D(realGlobalTransform3D(mesh.space), storedTransform3D(matrixToTransform3D(mesh.own)))
    : realGlobalTransform3D(object);
  if (basisScale === 1) return global;
  return {
    basis_x: vector3Scaled(global.basis_x, basisScale),
    basis_y: vector3Scaled(global.basis_y, basisScale),
    basis_z: vector3Scaled(global.basis_z, basisScale),
    origin: global.origin,
  };
}
