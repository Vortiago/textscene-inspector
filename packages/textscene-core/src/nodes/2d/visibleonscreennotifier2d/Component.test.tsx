import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { ViewShow } from '@textscene/utils/viewShow';
import { parsedNode } from '../../../parser/testing/parserKit';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { createEditRects, EditRectsProvider } from '../../../r3f/editRect/editRects';
import { boundsOf } from '../../../resources/shapes/shape2d/rects';
import { debugMeshesOf } from '../../physics/2d/shared/debugDrawing.testkit';
import { VisibleOnScreenNotifier2D } from './Component';
import '.';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const meshesOf = (properties: Record<string, string> = {}, show: Partial<ViewShow> = { gizmos: true }) =>
  debugMeshesOf(
    { type: 'VisibleOnScreenNotifier2D', Component: VisibleOnScreenNotifier2D, properties },
    show
  );

async function coveredBy(properties: Record<string, string>) {
  const [mesh] = await meshesOf(properties);
  return boundsOf(mesh!.arrays.points);
}

async function publishedEditRect(properties: Record<string, string>) {
  const rects = createEditRects();
  await ReactThreeTestRenderer.create(
    <EditRectsProvider rects={rects}>
      <NodePathProvider path="Root/X">
        <VisibleOnScreenNotifier2D
          node={parsedNode({ type: 'VisibleOnScreenNotifier2D', name: 'X' }, properties)}
        />
      </NodePathProvider>
    </EditRectsProvider>
  );
  return rects.get('Root/X');
}

describe('<VisibleOnScreenNotifier2D>', () => {
  it('fills its rect alone, with no outline', async () => {
    const meshes = await meshesOf();

    expect(meshes.map(({ arrays }) => arrays.primitive)).toEqual(['triangles']);
    expect(await coveredBy({})).toEqual({ x: -10, y: -10, w: 20, h: 20 });
  });

  it('fills in the pink of the editor', async () => {
    const [mesh] = await meshesOf();

    expect(mesh!.arrays.colors![0]).toEqual({ r: 1, g: 0.5, b: 1, a: expect.closeTo(0.2, 6) });
  });

  it('fills the absolute rect of a negative size (edge case)', async () => {
    expect(await coveredBy({ rect: 'Rect2(0, 0, -15, -15)' })).toEqual({ x: -15, y: -15, w: 15, h: 15 });
  });

  it.each([
    ['show_rect off', { show_rect: 'false' }, { gizmos: true }],
    ['the Gizmos toggle off', {}, { gizmos: false }],
    ['the Collisions toggle alone', {}, { gizmos: false, collisions: true }],
  ])('draws nothing with %s', async (_case, properties, show) => {
    expect(await meshesOf(properties, show)).toEqual([]);
  });

  // visible_on_screen_notifier_2d.cpp:52
  it('publishes its rect as its edit rect', async () => {
    expect(await publishedEditRect({ rect: 'Rect2(1, 2, -15, 4)' })).toEqual({ x: 1, y: 2, w: -15, h: 4 });
  });

  // visible_on_screen_notifier_2d.cpp:57
  it('has no edit rect with show_rect off', async () => {
    expect(await publishedEditRect({ show_rect: 'false' })).toBeUndefined();
  });
});
