import { describe, expect, it } from 'vitest';
import type { CanvasItemMaterialProperties } from '../resources/materials/canvasitemmaterial/types';
import { cellU, cellV, cellX, cellY, flipbookCell, particlesFlipbook } from './particlesFlipbook';

const SHEET = { hFrames: 2, vFrames: 2, loop: false };

describe('particlesFlipbook', () => {
  it('reads the frame counts and loop of a material with particles_animation', () => {
    const material = {
      particlesAnimation: true,
      particlesAnimHFrames: 4,
      particlesAnimVFrames: 3,
      particlesAnimLoop: true,
    } as CanvasItemMaterialProperties;
    expect(particlesFlipbook(material)).toEqual({ hFrames: 4, vFrames: 3, loop: true });
  });

  it('is null without particles_animation, or without a material', () => {
    expect(particlesFlipbook({ particlesAnimation: false } as CanvasItemMaterialProperties)).toBeNull();
    expect(particlesFlipbook(null)).toBeNull();
  });
});

describe('flipbookCell', () => {
  it('picks the cell floor(z × frames), and windows the UV to it', () => {
    // z 0.5 of 4 frames is cell 2: column 0, row 1.
    expect(flipbookCell(SHEET, 0.5)).toEqual({ hFrames: 2, vFrames: 2, uOffset: 0, vOffset: 0.5 });
  });

  it('holds the last cell when it does not loop', () => {
    expect(flipbookCell(SHEET, 5)).toMatchObject({ uOffset: 0.5, vOffset: 0.5 });
    expect(flipbookCell(SHEET, -1)).toMatchObject({ uOffset: 0, vOffset: 0 });
  });

  it('wraps past the last cell when it loops, as GLSL mod does for a negative z', () => {
    const loop = { ...SHEET, loop: true };
    expect(flipbookCell(loop, 1.25)).toMatchObject({ uOffset: 0.5, vOffset: 0 });
    expect(flipbookCell(loop, -0.25)).toMatchObject({ uOffset: 0.5, vOffset: 0.5 });
  });

  it('falls back to the first cell for a z that is not finite', () => {
    expect(flipbookCell(SHEET, Number.NaN)).toMatchObject({ uOffset: 0, vOffset: 0 });
  });

  it('shows the whole texture with no flipbook', () => {
    expect(flipbookCell(null, 0.7)).toEqual({ hFrames: 1, vFrames: 1, uOffset: 0, vOffset: 0 });
  });
});

describe('a vertex in a flipbook cell', () => {
  const cell = { hFrames: 4, vFrames: 2, uOffset: 0.25, vOffset: 0.5 };

  it('shrinks the vertex to the cell size', () => {
    expect([cellX(cell, 8), cellY(cell, 8)]).toEqual([2, 4]);
  });

  it('windows U from the cell offset', () => {
    expect([cellU(cell, 0), cellU(cell, 1)]).toEqual([0.25, 0.5]);
  });

  it('windows V up from the bottom of a V-down cell', () => {
    expect([cellV(cell, 1), cellV(cell, 0)]).toEqual([0.5, 0]);
  });

  it('keeps the sign of a negative vertex when it shrinks', () => {
    expect([cellX(cell, -4), cellY(cell, -4)]).toEqual([-1, -2]);
  });

  it('shrinks a vertex at the origin to the origin', () => {
    expect([cellX(cell, 0), cellY(cell, 0)]).toEqual([0, 0]);
  });

  it('windows a U below the cell back to the cell offset minus the shrunk span', () => {
    expect(cellU(cell, -1)).toBe(0);
  });

  it('windows the middle of V to a quarter of the sheet', () => {
    expect(cellV(cell, 0.5)).toBe(0.25);
  });

  it('windows a V above the cell past the top of the texture', () => {
    expect(cellV(cell, 2)).toBe(1);
  });

  it('leaves a vertex of the whole texture unchanged', () => {
    const whole = flipbookCell(null, 0);
    expect([cellX(whole, 3), cellY(whole, -3), cellU(whole, 0.4), cellV(whole, 0.4)]).toEqual([
      3, -3, 0.4, 0.4,
    ]);
  });
});
