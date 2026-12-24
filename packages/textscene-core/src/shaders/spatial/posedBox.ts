import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { surfaceBoxEnd } from '../../godot/math/aabb.js';
import { drawSkeleton, type Drawable } from '../pipeline/drawable.js';
import { transformBox, transformStoredBox } from '../pipeline/transformBox.js';

/** The rest box of the vertices that one bone moves. */
interface BoneBox {
  readonly bone: number;
  readonly box: THREE.Box3;
}

/** The bones that move a vertex, and no others: one vertex can name joint 65,535 of a small file. */
const boneBoxesOf = perObject((geometry: THREE.BufferGeometry): readonly BoneBox[] => {
  const position = geometry.getAttribute('position');
  const bones = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  if (!position || !bones || !weights) return [];
  const boxes = new Map<number, THREE.Box3>();
  const vertex = new THREE.Vector3();
  for (let index = 0; index < position.count; index++) {
    vertex.fromBufferAttribute(position, index);
    for (let lane = 0; lane < bones.itemSize; lane++) {
      if (weights.getComponent(index, lane) === 0) continue;
      const bone = bones.getComponent(index, lane);
      const box = boxes.get(bone) ?? new THREE.Box3();
      boxes.set(bone, box.expandByPoint(vertex));
    }
  }
  return Array.from(boxes, ([bone, box]) => ({ bone, box }));
});

/** Scratch of `writePosedBox`. */
const boneBox = new THREE.Box3();
const boneToMesh = new THREE.Matrix4();
const boneMatrix = new THREE.Matrix4();

/**
 * Writes the world box of a skinned surface under its pose. False where no bone moves a vertex.
 * @perFrame mesh_storage.cpp:719-805, rendering_server.cpp:925-975
 */
export function writePosedBox(object: THREE.Object3D, target: THREE.Box3): boolean {
  const skeleton = drawSkeleton(object);
  if (!skeleton) return false;
  const { bones, boneInverses } = skeleton;
  const mesh = object as Drawable;
  const skin = object as THREE.SkinnedMesh;
  const boxes = boneBoxesOf(mesh.geometry);
  target.makeEmpty();
  for (let index = 0; index < boxes.length; index++) {
    const { bone, box } = boxes[index]!;
    // A broken file can name a bone the skeleton does not have, or none for a vertex.
    const moving = bones[bone];
    if (!moving) continue;
    const { min, max } = boneBox.copy(box);
    max.set(surfaceBoxEnd(min.x, max.x), surfaceBoxEnd(min.y, max.y), surfaceBoxEnd(min.z, max.z));
    // From the bones: three updates no skeleton of a surface it culls (r187 `WebGLObjects.js:46-56`).
    boneMatrix.multiplyMatrices(moving.matrixWorld, boneInverses[bone]!);
    // Native lines and points have identity bind matrices.
    if (skin.isSkinnedMesh)
      boneToMesh.multiplyMatrices(skin.bindMatrixInverse, boneMatrix).multiply(skin.bindMatrix);
    target.union(transformBox(boneBox, skin.isSkinnedMesh ? boneToMesh : boneMatrix));
  }
  return !transformStoredBox(target, mesh.matrixWorld).isEmpty();
}
