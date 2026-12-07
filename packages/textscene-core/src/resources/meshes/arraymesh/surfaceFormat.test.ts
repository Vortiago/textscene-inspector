import { describe, expect, it } from 'vitest';
import { surfaceLayout } from './surfaceFormat.js';

/** VERTEX|NORMAL|TANGENT|BONES|WEIGHTS, format version 2: four influences, 16 B a vertex. */
const FOUR_WEIGHTS = 34359741447;
/** The same surface with ARRAY_FLAG_COMPRESS_ATTRIBUTES: skin bytes are never quantised. */
const FOUR_WEIGHTS_COMPRESSED = 34896612359;
/** The same surface with ARRAY_FLAG_USE_8_BONE_WEIGHTS: eight influences, 32 B a vertex. */
const EIGHT_WEIGHTS = 34493959175;
/** VERTEX|NORMAL|TANGENT, format version 2: no skin bit, however long its `skin_data` is. */
const NO_SKIN = 34359738375;
/** BONES without WEIGHTS: an index is nothing without its weight. */
const BONES_ONLY = 34359739399;
/** WEIGHTS without BONES: a weight names no bone to move the vertex with. */
const WEIGHTS_ONLY = 34359740423;

describe('a surface layout from the format bits', () => {
  it('gives four-weight skin its 16-byte record', () => {
    expect(surfaceLayout(FOUR_WEIGHTS).skin).toEqual({ perVertex: 4, stride: 16 });
  });

  it('gives eight-weight skin its 32-byte record', () => {
    expect(surfaceLayout(EIGHT_WEIGHTS).skin).toEqual({ perVertex: 8, stride: 32 });
  });

  it('keeps the skin record of a compressed surface the plain surface record, byte for byte', () => {
    expect(surfaceLayout(FOUR_WEIGHTS_COMPRESSED).skin).toEqual({ perVertex: 4, stride: 16 });
  });

  it('gives no skin to a surface with neither BONES nor WEIGHTS', () => {
    expect(surfaceLayout(NO_SKIN).skin).toBeUndefined();
  });

  it('gives no skin when only one of BONES and WEIGHTS is set (edge case)', () => {
    expect(surfaceLayout(BONES_ONLY).skin).toBeUndefined();
    expect(surfaceLayout(WEIGHTS_ONLY).skin).toBeUndefined();
  });
});
