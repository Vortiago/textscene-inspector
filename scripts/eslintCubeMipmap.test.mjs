import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const SKY = 'packages/textscene-core/src/resources/sky/cubeRadiance.ts';

describe('automatic cube mipmaps on Windows WARP (#2444)', () => {
  it.each([
    'gl.generateMipmap(gl.TEXTURE_CUBE_MAP)',
    'context.generateMipmap(WebGL2RenderingContext.TEXTURE_CUBE_MAP)',
    "gl['generateMipmap'](gl['TEXTURE_CUBE_MAP'])",
  ])('reports %s', async (code) => {
    expect(await reportedOn(code, SKY)).toEqual(['no-restricted-syntax']);
  });

  it.each([
    "const TEXTURE_CUBE_MAP = 'TEXTURE_2D'; gl.generateMipmap(gl[TEXTURE_CUBE_MAP])",
    "const generateMipmap = 'getTexParameter'; gl[generateMipmap](gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL)",
    'gl.generateMipmap(gl.TEXTURE_2D)',
    'gl.generateMipmap(gl.TEXTURE_2D_ARRAY)',
    'gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube)',
  ])('allows %s', async (code) => {
    expect(await reportedOn(code, SKY)).toEqual([]);
  });
});
