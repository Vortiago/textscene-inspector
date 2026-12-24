import * as THREE from 'three';
import { standInHostOf } from '../pipeline/drawPlace.js';
import { perObject } from '@textscene/utils/perObject';
import { BONE_ROWS } from '../../godot/rendering/skeletonBuffer.js';
import { drawSkeleton, type Drawable, type SkinDraw } from '../pipeline/drawable.js';

/** `has_normal` and its padding to the vec4 alignment of `data` (std430). */
const FLAG_WORDS = 4;

const ROW_WORDS = 4;

const BONE_WORDS = BONE_ROWS * ROW_WORDS;

const boneInBind = new THREE.Matrix4();

const boneCount = (mesh: Drawable) => drawSkeleton(mesh)!.bones.length;

/** Each skinned draw's words as floats and as the words they are, rewritten in place: no garbage a draw. */
const wordsOf = perObject(
  (mesh: Drawable) => {
    const floats = new Float32Array(FLAG_WORDS + boneCount(mesh) * BONE_WORDS);
    return { floats, words: new Uint32Array(floats.buffer) };
  },
  { stamp: boneCount }
);

/**
 * `has_normal`, then each bone in the drawn skin's bind space as three rows (`skinning_vertex.glsl.js`).
 * @perFrame
 */
export function skeletonWords(draw: SkinDraw): Uint32Array {
  const own = drawSkeleton(draw);
  const mesh = (standInHostOf(draw) ?? (own ? draw : draw.parent)) as Drawable;
  const { floats, words } = wordsOf(mesh);
  floats[0] = mesh.geometry.hasAttribute('normal') ? 1 : 0;
  const { boneMatrices, bones } = own ?? drawSkeleton(mesh)!;
  const bound = mesh as THREE.SkinnedMesh;
  for (let bone = 0; bone < bones.length; bone++) {
    boneInBind.fromArray(boneMatrices!, bone * 16);
    if (bound.isSkinnedMesh) {
      boneInBind.premultiply(bound.bindMatrixInverse).multiply(bound.bindMatrix);
    }
    writeRows(boneInBind, floats, FLAG_WORDS + bone * BONE_WORDS);
  }
  return words;
}

/** The top three rows of `matrix`, which three stores by column. */
function writeRows(matrix: THREE.Matrix4, floats: Float32Array, start: number): void {
  const e = matrix.elements;
  for (let row = 0; row < BONE_ROWS; row++)
    for (let column = 0; column < ROW_WORDS; column++)
      floats[start + row * ROW_WORDS + column] = e[row + column * 4]!;
}
