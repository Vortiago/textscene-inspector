import { describe, expect, it } from 'vitest';
import { ABSENT_ATLAS_EXTENT, ATLAS_TEXTURE_TYPE } from './atlasTexture.js';

describe('atlasTexture facts', () => {
  it('names the class and the one-texel size of a missing atlas', () => {
    expect([ATLAS_TEXTURE_TYPE, ABSENT_ATLAS_EXTENT]).toEqual(['AtlasTexture', 1]);
  });
});
