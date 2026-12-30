import { describe, expect, it, vi } from 'vitest';
import { subResource } from '../../../../testing/subResource';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import { ShapeCast2D } from './Component';
import '.';
import '../../../../resources/sliceRegistrations';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const SEGMENT = subResource('SegmentShape2D', 'Shape', { b: 'Vector2(0, 10)' });

const meshesOf = (properties?: Record<string, string>) =>
  debugMeshesOf(
    { type: 'ShapeCast2D', Component: ShapeCast2D, properties, resources: [SEGMENT] },
    { collisions: true }
  );

describe('<ShapeCast2D>', () => {
  it('draws its shape as far as the target, and one length of the shape past it', async () => {
    const [mesh] = await meshesOf({ shape: 'SubResource("Shape")', target_position: 'Vector2(0, 40)' });

    expect(Math.max(...mesh!.arrays.points.map(({ y }) => y))).toBe(50);
  });

  it('draws in grey when it is disabled', async () => {
    const [mesh] = await meshesOf({ shape: 'SubResource("Shape")', enabled: 'false' });

    const [colour] = mesh!.arrays.colors!;
    expect([colour!.r, colour!.g]).toEqual([colour!.b, colour!.b]);
  });

  it.each(['PluginShape2D', 'Shape2D'])(
    'draws nothing for a %s, which Godot cannot make (error path)',
    async (type) => {
      const properties = { shape: 'SubResource("Shape")' };
      const resources = [subResource(type, 'Shape', {})];
      const node = { type: 'ShapeCast2D', Component: ShapeCast2D, properties, resources };

      expect(await debugMeshesOf(node, { collisions: true })).toEqual([]);
    }
  );

  it('draws nothing without a shape (edge case)', async () => {
    expect(await meshesOf()).toEqual([]);
  });
});
