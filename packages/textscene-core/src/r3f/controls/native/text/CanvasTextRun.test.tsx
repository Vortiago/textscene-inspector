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

/** The raster width and the bounds of each mesh that draws `text`. */
async function drawnRasters(text: string, tabStopsPx?: number[]) {
  const layout = shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 0,
    fontMetrics: FACE,
    tabStopsPx,
  });
  const { scene } = await ReactThreeTestRenderer.create(
    <CanvasTextRun layout={layout} fontSizePx={16} tint={WHITE} />
  );
  return scene.findAllByType('Mesh').map(({ instance }) => {
    const { geometry, material } = instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const bounds = new THREE.Box3().setFromBufferAttribute(
      geometry.getAttribute('position') as THREE.BufferAttribute
    );
    return { widthPx: (material.map as THREE.DataTexture).image.width, bounds };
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
});
