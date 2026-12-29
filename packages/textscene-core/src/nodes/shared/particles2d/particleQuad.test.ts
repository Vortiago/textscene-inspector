import { describe, expect, it } from 'vitest';
import { DRAWN_TEXTURE, type CanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import { particleQuad, shadedParticleQuad } from './particleQuad';

function textureOf(atlasCell?: object): CanvasMeshTexture {
  return { size: { width: 16, height: 8 }, [DRAWN_TEXTURE]: { atlasCell } } as unknown as CanvasMeshTexture;
}

const uvsOf = (quad: ReturnType<typeof particleQuad>) => [...quad.getAttribute('uv').array];

describe('particleQuad', () => {
  it('spans the whole texture, its top row at V 1', () => {
    expect(uvsOf(particleQuad(16, 8))).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
  });
});

describe('shadedParticleQuad', () => {
  it('spans the whole of a texture with an image of its own', () => {
    expect(uvsOf(shadedParticleQuad(textureOf()))).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
  });

  it('spans the region of an AtlasTexture (cpu_particles_2d.cpp:197-204, gpu_particles_2d.cpp:702-709)', () => {
    const cell = { x: 14, y: 30, w: 16, h: 8 };
    const region = { x: 2, y: 2, w: 16, h: 16 };
    const quad = shadedParticleQuad(textureOf({ cell, region, sheetSize: { width: 64, height: 128 } }));
    expect(uvsOf(quad)).toEqual([0.25, 0.75, 0.5, 0.75, 0.5, 0.625, 0.25, 0.625]);
    expect(quad.getAttribute('position').getX(1)).toBe(8);
  });

  it('keeps the size of a region at the origin of its atlas', () => {
    const cell = { x: 0, y: 0, w: 16, h: 8 };
    const quad = shadedParticleQuad(textureOf({ cell, region: cell, sheetSize: { width: 32, height: 32 } }));
    expect(uvsOf(quad)).toEqual([0, 1, 0.5, 1, 0.5, 0.75, 0, 0.75]);
    expect(quad.getAttribute('position').getY(0)).toBe(-4);
  });
});
