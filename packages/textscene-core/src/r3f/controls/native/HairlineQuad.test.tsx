import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PixelSnapProvider } from '../../contexts/PixelSnapContext';
import { HairlineQuad } from './HairlineQuad';

type LineProps = Pick<Parameters<typeof HairlineQuad>[0], 'axis' | 'atPx' | 'startPx' | 'lengthPx'>;

/** The rect the line covers, y down. */
async function rectOf(line: LineProps, snapsVertices = false) {
  const { scene } = await ReactThreeTestRenderer.create(
    <PixelSnapProvider transforms={false} vertices={snapsVertices} viewportSize={{ x: 64, y: 64 }}>
      <HairlineQuad {...line} color={new THREE.Color()} opacity={1} renderOrder={0} />
    </PixelSnapProvider>
  );
  const { min, max } = new THREE.Box3().setFromObject(scene.instance as unknown as THREE.Object3D);
  return { x: min.x, y: 0 - max.y, w: max.x - min.x, h: max.y - min.y };
}

describe('<HairlineQuad>', () => {
  it('runs a horizontal line along x, half a pixel before its place', async () => {
    expect(await rectOf({ axis: 'horizontal', atPx: 10, startPx: 4, lengthPx: 20 })).toEqual({
      x: 4,
      y: 9.5,
      w: 20,
      h: 1,
    });
  });

  it('runs a vertical line down from 0 where no start is given', async () => {
    expect(await rectOf({ axis: 'vertical', atPx: 10, lengthPx: 20 })).toEqual({ x: 9.5, y: 0, w: 1, h: 20 });
  });

  it('starts a whole pixel before its place where the vertices snap', async () => {
    expect(await rectOf({ axis: 'horizontal', atPx: 10, lengthPx: 20 }, true)).toMatchObject({ y: 9, h: 1 });
  });
});
