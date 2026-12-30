import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { Rgba } from '../../../../godot/math/math';
import { painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { GradientRasterQuad } from './GradientRasterQuad';
import { COLOR_HUE_COLUMN, COLOR_HUE_ROW, type GradientRaster } from './gradientRaster';

interface DrawnMaterial extends THREE.Material {
  readonly map: THREE.DataTexture;
  readonly color: THREE.Color;
}

async function materialOf(raster: GradientRaster, textureTint?: Rgba, itemTint?: Rgba) {
  const { scene } = await ReactThreeTestRenderer.create(
    <GradientRasterQuad
      raster={raster}
      width={120}
      height={20}
      tint={painterTint(itemTint)}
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

  it('multiplies the texture with its tint and that of the item, in sRGB', async () => {
    const item = { r: 0.5, g: 1, b: 1, a: 0.5 };
    const { color, opacity } = await materialOf(COLOR_HUE_ROW, { r: 0.8, g: 0, b: 1, a: 0.5 }, item);
    const linear = new THREE.Color().setRGB(0.4, 0, 1, THREE.SRGBColorSpace);
    expect(color.toArray()).toEqual(linear.toArray().map((channel) => expect.closeTo(channel, 6)));
    expect(opacity).toBe(0.25);
  });

  it('draws white over a texture with no tint', async () => {
    const { color, opacity } = await materialOf(COLOR_HUE_ROW);
    expect([color.r, color.g, color.b, opacity]).toEqual([1, 1, 1, 1]);
  });
});
