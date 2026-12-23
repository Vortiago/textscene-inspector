import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import CanvasTextRun from './CanvasTextRun';
import { MAX_RASTER_WIDTH_PX } from './canvasTextPainter';
import { createRuntimeFontMetrics } from './runtimeFontMetrics';
import { shapeText } from './textLayout';

const FACE = createRuntimeFontMetrics({
  hasGlyph: () => true,
  scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
  measureWidthUnits: (text) => text.length * 500,
  cssFontFamily: 'canvas-text-run-test',
});
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** The raster size and the bounds of each mesh that draws `text`. */
async function drawnRasters(text: string, tabStopsPx?: number[], mipmapped?: boolean) {
  const layout = shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 0,
    fontMetrics: FACE,
    tabStopsPx,
  });
  const { scene } = await ReactThreeTestRenderer.create(
    <CanvasTextRun layout={layout} fontSizePx={16} tint={WHITE} mipmapped={mipmapped} />
  );
  return scene.findAllByType('Mesh').map(({ instance }) => {
    const { geometry, material } = instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const bounds = new THREE.Box3().setFromBufferAttribute(
      geometry.getAttribute('position') as THREE.BufferAttribute
    );
    const { width: widthPx, height: heightPx } = (material.map as THREE.DataTexture).image;
    return { widthPx, heightPx, bounds };
  });
}

describe('<CanvasTextRun>', () => {
  it('draws a run that fits a texture on one mesh', async () => {
    expect(await drawnRasters('AB')).toHaveLength(1);
  });

  it('keeps each raster of a run past a wide tab under the texture limit', async () => {
    const widthsPx = (await drawnRasters('A\tB', [20_000])).map(({ widthPx }) => widthPx);
    expect(widthsPx).toHaveLength(2);
    expect(Math.max(...widthsPx)).toBeLessThanOrEqual(MAX_RASTER_WIDTH_PX);
  });

  it('puts the raster past the tab at the place of its glyphs', async () => {
    const { min, max } = (await drawnRasters('A\tB', [20_000]))[1]!.bounds;
    expect(min.x).toBeGreaterThan(20_000 - 32);
    expect(max.x).toBeLessThan(20_000 + 32);
  });

  // A font page halves to whole texels, as its size is a power of two (`text_server_adv.cpp:871-884`).
  it('holds the mip texels of one raster in each raster of a mipmapped run, down to a block of 64 px', async () => {
    const rasters = await drawnRasters('A'.repeat(1000), undefined, true);
    expect(rasters.length).toBeGreaterThan(1);
    for (const { widthPx, heightPx, bounds } of rasters) {
      expect([Math.abs(bounds.min.x % 64), widthPx % 64, heightPx % 64]).toEqual([0, 0, 0]);
      expect(bounds.max.x - bounds.min.x).toBe(widthPx);
    }
  });

  it('keeps each raster of a mipmapped run under the texture limit', async () => {
    const widthsPx = (await drawnRasters('A'.repeat(1000), undefined, true)).map(({ widthPx }) => widthPx);
    expect(Math.max(...widthsPx)).toBeLessThanOrEqual(MAX_RASTER_WIDTH_PX);
  });
});
