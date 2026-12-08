import { bool } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';

/**
 * @canonical read a render target's rows unflipped
 * Turns off three's WebGL flip of a render-target read (r187 `TextureNode.js:412`). A constant, not a
 * uniform: SwiftShader takes minutes on a shader that branches on a uniform flip at each of many reads.
 */
export function readAsStored(texture: TextureNode): void {
  readFlipFrom(texture, bool(false));
}

/** Reads `texture`'s rows in reverse: Godot stores an image's top row first, and WebGL its bottom row. */
export function readRowsReversed(texture: TextureNode): void {
  readFlipFrom(texture, bool(true));
}

/** Reads `texture` flipped where `flip` holds, in place of three's per-object flip uniform. */
export function readFlipFrom(texture: TextureNode, flip: Node): void {
  (texture as unknown as { _flipYUniform: Node })._flipYUniform = flip;
}

/** Whether `texture` reads its rows reversed for good, as `readRowsReversed` sets. */
export function hasRowsReversed(texture: TextureNode): boolean {
  const base = (texture as unknown as { getBase(): TextureNode }).getBase();
  const flip = (base as unknown as { _flipYUniform: { isConstNode?: boolean; value?: unknown } | null })
    ._flipYUniform;
  return flip?.isConstNode === true && flip.value === true;
}
