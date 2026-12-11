import { describe, expect, it } from 'vitest';
import { gltfBlendShapeIndices } from './gltfBlendShapes.js';

describe('gltfBlendShapeIndices', () => {
  it('uses the first primitive and fills a missing name', () => {
    expect(
      gltfBlendShapeIndices({
        primitives: [{ targets: [{}, {}] }, { targets: [{}] }],
        extras: { targetNames: ['lift'] },
      })
    ).toEqual({ lift: 0, morph_1: 1 });
  });

  it('has no shape table for a mesh without targets', () => {
    expect(gltfBlendShapeIndices({ primitives: [{}], extras: { targetNames: ['lift'] } })).toBeUndefined();
  });

  it('deduplicates sanitised names and formats JSON numbers as floats', () => {
    expect(
      gltfBlendShapeIndices({
        primitives: [{ targets: [{}, {}, {}] }],
        extras: { targetNames: ['eye:blink', 'eye_blink', 7] },
      })
    ).toEqual({ eye_blink: 0, 'eye_blink 2': 1, '7.0': 2 });
  });
});
