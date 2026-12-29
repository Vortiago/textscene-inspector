import { describe, expect, it, vi } from 'vitest';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import { CollisionPolygon2D } from './Component';
import '.';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TRIANGLE = 'PackedVector2Array(0, 0, 20, 0, 0, 20)';

const primitivesOf = async (properties: Record<string, string>) => {
  const node = { type: 'CollisionPolygon2D', Component: CollisionPolygon2D, properties };
  const meshes = await debugMeshesOf(node, { collisions: true });
  return meshes.map(({ arrays }) => arrays.primitive);
};

describe('<CollisionPolygon2D>', () => {
  it('draws its pieces, its outline, then its one-way arrow', async () => {
    const drawn = await primitivesOf({ polygon: TRIANGLE, one_way_collision: 'true' });

    expect(drawn).toEqual(['triangles', 'lines', 'triangles']);
  });

  it('draws a disabled polygon as any other', async () => {
    expect(await primitivesOf({ polygon: TRIANGLE, disabled: 'true' })).toEqual(['triangles', 'lines']);
  });

  it('draws nothing without a polygon (edge case)', async () => {
    expect(await primitivesOf({})).toEqual([]);
  });
});
