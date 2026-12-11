import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { BONE_ROWS } from '../../godot/rendering/skeletonBuffer.js';

/** `has_normal` and its padding to the vec4 alignment of `data` (std430). */
const FLAG_WORDS = 4;

const ROW_WORDS = 4;

const BONE_WORDS = BONE_ROWS * ROW_WORDS;

const boneInBind = new THREE.Matrix4();

/** Each skinned draw's words as floats and as the words they are, rewritten in place: no garbage a draw. */
const wordsOf = perObject(
  (mesh: THREE.SkinnedMesh) => {
    const floats = new Float32Array(FLAG_WORDS + mesh.skeleton.bones.length * BONE_WORDS);
    return { floats, words: new Uint32Array(floats.buffer) };
  },
  { stamp: (mesh) => mesh.skeleton.bones.length }
);

/**
 * `has_normal`, then each bone in the drawn skin's bind space as three rows (`skinning_vertex.glsl.js`).
 * @perFrame
 */
export function skeletonWords(draw: THREE.Object3D): Uint32Array {
  const mesh = skinnedHostOf(draw);
  const { floats, words } = wordsOf(mesh);
  floats[0] = mesh.geometry.hasAttribute('normal') ? 1 : 0;
  const { boneMatrices } = mesh.skeleton;
  for (let bone = 0; bone < mesh.skeleton.bones.length; bone++) {
    boneInBind
      .fromArray(boneMatrices!, bone * 16)
      .premultiply(mesh.bindMatrixInverse)
      .multiply(mesh.bindMatrix);
    writeRows(boneInBind, floats, FLAG_WORDS + bone * BONE_WORDS);
  }
  return words;
}

/** A point draw is a child of the skinned surface it draws, so it skins with the surface's bones. */
function skinnedHostOf(draw: THREE.Object3D): THREE.SkinnedMesh {
  return ((draw as THREE.SkinnedMesh).isSkinnedMesh ? draw : draw.parent) as THREE.SkinnedMesh;
}

/** The top three rows of `matrix`, which three stores by column. */
function writeRows(matrix: THREE.Matrix4, floats: Float32Array, start: number): void {
  const e = matrix.elements;
  for (let row = 0; row < BONE_ROWS; row++)
    for (let column = 0; column < ROW_WORDS; column++)
      floats[start + row * ROW_WORDS + column] = e[row + column * 4]!;
}
