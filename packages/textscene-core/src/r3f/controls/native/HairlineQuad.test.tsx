import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RECTANGULAR_LINES, writeLineViewport } from '../../canvasMesh/rectangularLineDraw';
import { ClippedToRect } from './controlClipping';
import { HairlineQuad } from './HairlineQuad';

type LineProps = Pick<Parameters<typeof HairlineQuad>[0], 'axis' | 'atPx' | 'startPx' | 'lengthPx'>;

const PAINT = { color: new THREE.Color(), opacity: 1, renderOrder: 0 };

async function meshOf(line: LineProps) {
  const { scene } = await ReactThreeTestRenderer.create(<HairlineQuad {...line} {...PAINT} />);
  return scene.findByType('Mesh').instance as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
}

/** The segment the line runs along, y down. */
async function segmentOf(line: LineProps) {
  const { min, max } = new THREE.Box3().setFromObject(await meshOf(line));
  return { x: min.x, y: 0 - max.y, w: max.x - min.x, h: max.y - min.y };
}

describe('<HairlineQuad>', () => {
  it('runs a horizontal line along x at its place, with no width of its own', async () => {
    expect(await segmentOf({ axis: 'horizontal', atPx: 10, startPx: 4, lengthPx: 20 })).toEqual({
      x: 4,
      y: 10,
      w: 20,
      h: 0,
    });
  });

  it('runs a vertical line down from 0 where no start is given', async () => {
    expect(await segmentOf({ axis: 'vertical', atPx: 10, lengthPx: 20 })).toEqual({
      x: 10,
      y: 0,
      w: 0,
      h: 20,
    });
  });

  it('takes its width in the vertex stage, one pixel of the target at any zoom', async () => {
    const { material, onBeforeRender } = await meshOf({ axis: 'horizontal', atPx: 10, lengthPx: 20 });
    expect(material.customProgramCacheKey()).toContain(RECTANGULAR_LINES.cacheKey);
    expect(onBeforeRender).toBe(writeLineViewport);
  });

  it('takes the clip of the Control around it', async () => {
    const { scene } = await ReactThreeTestRenderer.create(
      <ClippedToRect rect={{ x: 0, y: 0, w: 8, h: 8 }}>
        <HairlineQuad axis="horizontal" atPx={4} lengthPx={20} {...PAINT} />
      </ClippedToRect>
    );
    const { material } = scene.findByType('Mesh').instance as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.Material
    >;
    expect(material.clippingPlanes).toHaveLength(4);
  });
});
