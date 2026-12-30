import { describe, expect, it } from 'vitest';
import { GradientColorSpace } from '../../../../godot/scene/gradientTexture';
import { rasterizeGradientTexture2D } from '../../../../resources/textures/gradienttexture2d/build';
import { COLOR_HUE_COLUMN, COLOR_HUE_ROW, evenGradient, gradientRow } from './gradientRaster';

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

describe('evenGradient', () => {
  it('puts the first colour at 0 and the last at 1', () => {
    expect(evenGradient([RED, BLUE], GradientColorSpace.SRGB).stops).toEqual([
      { offset: 0, color: RED },
      { offset: 1, color: BLUE },
    ]);
  });

  it('stores an offset between them as a float', () => {
    const { stops } = evenGradient([RED, BLUE, RED, BLUE], GradientColorSpace.SRGB);
    expect(stops[1]!.offset).toBe(Math.fround(1 / 3));
  });

  it('blends in the space it is given', () => {
    const { interpolationColorSpace } = evenGradient([RED, BLUE], GradientColorSpace.OKLAB);
    expect(interpolationColorSpace).toBe(GradientColorSpace.OKLAB);
  });
});

describe('gradientRow', () => {
  it('runs from left to right in one row of texels', () => {
    expect(gradientRow(400)).toMatchObject({ width: 400, height: 1, fillTo: { x: 1, y: 0 } });
  });
});

describe('gradientRow, rasterised', () => {
  const texelsOf = (width: number) => {
    const { image } = rasterizeGradientTexture2D(
      gradientRow(width),
      evenGradient([RED, BLUE], GradientColorSpace.SRGB)
    );
    return [...(image as { data: Uint8Array }).data];
  };

  it('holds the first colour in its first texel and the last in its last', () => {
    expect(texelsOf(2)).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  });

  it('holds the first colour alone in one texel', () => {
    expect(texelsOf(1)).toEqual([255, 0, 0, 255]);
  });
});

describe('the color_hue icon (default_theme.cpp:1104-1128)', () => {
  it('runs through the hues, from red to red', () => {
    const colors = COLOR_HUE_ROW.gradient.stops.map(({ color: { r, g, b } }) => [r, g, b]);
    expect(colors).toEqual([
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
      [1, 0, 1],
      [1, 0, 0],
    ]);
  });

  it('has 800 texels across, or down where hue_slider transposes it', () => {
    expect(COLOR_HUE_ROW.texture).toMatchObject({ width: 800, height: 1, fillTo: { x: 1, y: 0 } });
    expect(COLOR_HUE_COLUMN.texture).toMatchObject({ width: 1, height: 800, fillTo: { x: 0, y: 1 } });
  });
});
