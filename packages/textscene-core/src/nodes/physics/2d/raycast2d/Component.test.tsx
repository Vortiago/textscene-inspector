import { describe, expect, it, vi } from 'vitest';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import { RayCast2D } from './Component';
import '.';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const meshesOf = (properties?: Record<string, string>) =>
  debugMeshesOf({ type: 'RayCast2D', Component: RayCast2D, properties }, { collisions: true });

describe('<RayCast2D>', () => {
  it('draws its arrow down to the default target', async () => {
    const [mesh] = await meshesOf();

    expect(Math.max(...mesh!.arrays.points.map(({ y }) => y))).toBe(50);
  });

  it('draws in grey when it is disabled', async () => {
    const [mesh] = await meshesOf({ enabled: 'false' });

    const [colour] = mesh!.arrays.colors!;
    expect([colour!.r, colour!.g]).toEqual([colour!.b, colour!.b]);
  });

  it('draws its head alone for a target of 1 px (edge case)', async () => {
    const [mesh] = await meshesOf({ target_position: 'Vector2(0, 1)' });

    expect(mesh!.arrays.points).toHaveLength(3);
  });
});
