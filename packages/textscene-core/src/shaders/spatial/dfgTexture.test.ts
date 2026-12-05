import { describe, expect, it } from 'vitest';
import { vec2 } from 'three/tsl';
import { dfgTextureNode } from './dfgTexture.js';

describe('dfgTextureNode', () => {
  it('reads at the UV the template gives, with no texture matrix three updates each draw', () => {
    expect(dfgTextureNode().sample(vec2(0.5, 0.5)).updateMatrix).toBe(false);
  });
});
