import * as THREE from 'three';
import { storedTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import { vector3Scaled } from '../../godot/math/vector.js';
import { isGodotSceneRoot } from '../../resources/formats/glb/godotNodes.js';
import { godotMatrixWorld, placedMeshFrame } from '../../resources/formats/glb/skinnedMeshSpace.js';
import { flattenGlbObjects, glbRows } from '../internal/glb-scene-root/glbHierarchy.js';
import { sceneSizeBelow } from '../internal/glb-scene-root/glbNodeUnits.js';
import { matrixToTransform3D, realGlobalTransform3D } from '../nodeTreeTransforms.js';

/** From the basis `object` draws to the basis of its node, which no baked root scale of a GLB reaches. */
export function nodeBasisScale(object: THREE.Object3D): number {
  let root: THREE.Object3D | null = object;
  while (root && !isGodotSceneRoot(root)) root = root.parent;
  if (!root) return 1;
  const entries = flattenGlbObjects(root);
  const row = glbRows(entries).find((row) => (row.transform ?? row.object) === object);
  return row ? sceneSizeBelow(entries, row.path) : 1;
}

// node_3d.cpp:655-660
/**
 * The global transform of the node `object` stands for. Each world matrix above it must be current.
 * @perFrame
 */
export function nodeGlobalTransform3D(object: THREE.Object3D, basisScale: number): Transform3D {
  const global = placedMeshFrame(object) ? skinnedMeshGlobal(object) : realGlobalTransform3D(object);
  if (basisScale === 1) return global;
  return {
    basis_x: vector3Scaled(global.basis_x, basisScale),
    basis_y: vector3Scaled(global.basis_y, basisScale),
    basis_z: vector3Scaled(global.basis_z, basisScale),
    origin: global.origin,
  };
}

const meshWorld = new THREE.Matrix4();

function skinnedMeshGlobal(mesh: THREE.Object3D): Transform3D {
  return storedTransform3D(matrixToTransform3D(godotMatrixWorld(mesh, meshWorld)));
}
