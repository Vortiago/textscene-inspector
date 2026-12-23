import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { surfaceBoxEnd } from '../../godot/math/aabb.js';
import { transformBox, transformStoredBox } from '../pipeline/transformBox.js';

/** The rest box of the vertices each bone of a skinned geometry moves, empty for a bone that moves none. */
const boneBoxesOf = perObject((geometry: THREE.BufferGeometry): readonly THREE.Box3[] => {
  const position = geometry.getAttribute('position');
  const bones = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const boxes: THREE.Box3[] = [];
  const vertex = new THREE.Vector3();
  for (let index = 0; index < position.count; index++) {
    vertex.fromBufferAttribute(position, index);
    for (let lane = 0; lane < bones.itemSize; lane++) {
      if (weights.getComponent(index, lane) === 0) continue;
      (boxes[bones.getComponent(index, lane)] ??= new THREE.Box3()).expandByPoint(vertex);
    }
  }
  return Array.from(boxes, (box = new THREE.Box3()) => box);
});

/** Scratch of `writePosedBox`. */
const boneBox = new THREE.Box3();
const boneToMesh = new THREE.Matrix4();
const boneMatrix = new THREE.Matrix4();

/**
 * Writes the world box of a skinned surface under its pose. False where no bone moves a vertex.
 * @perFrame mesh_storage.cpp:719-805, rendering_server.cpp:925-975
 */
export function writePosedBox(mesh: THREE.SkinnedMesh, target: THREE.Box3): boolean {
  const { boneMatrices, bones } = mesh.skeleton;
  const boxes = boneBoxesOf(mesh.geometry);
  target.makeEmpty();
  for (let bone = 0; bone < Math.min(boxes.length, bones.length); bone++) {
    if (boneBox.copy(boxes[bone]!).isEmpty()) continue;
    const { min, max } = boneBox;
    max.set(surfaceBoxEnd(min.x, max.x), surfaceBoxEnd(min.y, max.y), surfaceBoxEnd(min.z, max.z));
    boneToMesh
      .multiplyMatrices(mesh.bindMatrixInverse, boneMatrix.fromArray(boneMatrices!, bone * 16))
      .multiply(mesh.bindMatrix);
    target.union(transformBox(boneBox, boneToMesh));
  }
  return !transformStoredBox(target, mesh.matrixWorld).isEmpty();
}
