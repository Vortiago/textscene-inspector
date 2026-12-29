import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { GradientRasterQuad } from './GradientRasterQuad';
import { COLOR_HUE_COLUMN, COLOR_HUE_ROW, type GradientRaster } from './gradientRaster';

interface DrawnMaterial extends THREE.Material {
  readonly map: THREE.DataTexture;
  readonly color: THREE.Color;
}

async function materialOf(
  raster: GradientRaster,
  textureTint?: { r: number; g: number; b: number; a: number }
) {
  const { scene } = await ReactThreeTestRenderer.create(
    <GradientRasterQuad
      raster={raster}
      width={120}
      height={20}
      tint={painterTint()}
      textureTint={textureTint}
      renderOrder={0}
    />
  );
  return (scene.findByType('Mesh').instance as THREE.Mesh).material as DrawnMaterial;
}

describe('GradientRasterQuad', () => {
  it.each([
    ['row', COLOR_HUE_ROW, 800, 1],
    ['column', COLOR_HUE_COLUMN, 1, 800],
  ])('draws a %s as one texture of its own size', async (_, raster, width, height) => {
    expect((await materialOf(raster)).map.image).toMatchObject({ width, height });
  });

  it('multiplies the texture with its tint', async () => {
    const { color, opacity } = await materialOf(COLOR_HUE_ROW, { r: 1, g: 0, b: 0, a: 0.5 });
    expect([color.r, color.g, color.b, opacity]).toEqual([1, 0, 0, 0.5]);
  });

  it('draws white over a texture with no tint', async () => {
    const { color, opacity } = await materialOf(COLOR_HUE_ROW);
    expect([color.r, color.g, color.b, opacity]).toEqual([1, 1, 1, 1]);
  });
});
