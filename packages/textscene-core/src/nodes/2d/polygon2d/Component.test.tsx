import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Polygon2D } from './Component';
import { mountedSlots, onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';
import { parsePolygon2D } from './parser';
import type { ParsedHeading } from '../../../parser/utils';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

function node(rawProps: Record<string, string>, name = 'Poly'): TscnNode {
  const heading: ParsedHeading = { type: 'node', attributes: { name, type: 'Polygon2D' } };
  return {
    rawProperties: {},
    name,
    type: 'Polygon2D',
    children: [],
    properties: parsePolygon2D(heading, rawProps),
  };
}

async function render(n: TscnNode) {
  return ReactThreeTestRenderer.create(<Polygon2D node={n} />);
}

/** The vertex arrays the polygon asks its canvas shader slot to draw. */
async function drawnArrays(n: TscnNode) {
  await render(n);
  const [command] = onlySlot().commands;
  if (command?.kind !== 'mesh') throw new Error(`expected a mesh command, got ${command?.kind}`);
  return command.arrays;
}

describe('<Polygon2D>', () => {
  it('draws one vertex per polygon point, triangulated by index', async () => {
    const arrays = await drawnArrays(node({ polygon: 'PackedVector2Array(0, 0, 100, 0, 100, 100, 0, 100)' }));
    // Exactly the authored vertices: vertex identity keeps `uv` and `vertex_colors` aligned.
    expect([arrays.points.length, arrays.indices!.length]).toEqual([4, 6]);
  });

  it('keeps the Godot +Y-down points', async () => {
    const arrays = await drawnArrays(node({ polygon: 'PackedVector2Array(0, 0, 100, 0, 100, 100, 0, 100)' }));
    expect(arrays.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]);
  });

  it('draws the flat fill colour on every vertex', async () => {
    const arrays = await drawnArrays(
      node({ polygon: 'PackedVector2Array(0, 0, 10, 0, 10, 10)', color: 'Color(1, 0, 0, 1)' })
    );
    expect(arrays.colors).toEqual([{ r: 1, g: 0, b: 0, a: 1 }]);
  });

  it('carries the colour alpha into the vertex colour', async () => {
    const arrays = await drawnArrays(
      node({
        polygon: 'PackedVector2Array(0, 0, 10, 0, 10, 10)',
        color: 'Color(1, 0.329412, 0.611765, 0.501961)',
      })
    );
    expect(arrays.colors[0]!.a).toBeCloseTo(0.501961, 5);
  });

  it('hands the CanvasItem modulate to the slot as the final modulate', async () => {
    await render(
      node({
        polygon: 'PackedVector2Array(0, 0, 10, 0, 10, 10)',
        modulate: 'Color(0.5, 0.5, 0.5, 1)',
      })
    );
    expect(onlySlot().finalModulate).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });

  it('renders no mesh for a degenerate (< 3 vertex) polygon but keeps the group', async () => {
    const renderer = await render(node({ polygon: 'PackedVector2Array(0, 0, 10, 0)' }));
    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAllByType('Group').length).toBeGreaterThan(0);
  });

  it('shifts vertices by the offset', async () => {
    const arrays = await drawnArrays(
      node({ polygon: 'PackedVector2Array(0, 0, 10, 0, 10, 10)', offset: 'Vector2(5, 0)' })
    );
    expect(arrays.points.map(({ x }) => x)).toEqual([5, 15, 15]);
  });

  it("draws nothing for a polygon whose edges cross, as Godot's triangulation fails", async () => {
    await render(node({ polygon: 'PackedVector2Array(0, 0, 10, 10, 10, 0, 0, 10)' }));
    expect(mountedSlots()).toHaveLength(0);
  });

  it("triangulates by Godot's ear clipping, which a skeleton bends", async () => {
    const arrays = await drawnArrays(
      node({ polygon: 'PackedVector2Array(0, -20, 100, -20, 200, -20, 200, 20, 100, 20, 0, 20)' })
    );
    // `Triangulate::triangulate` clips these ears, so no diagonal spans the middle pair.
    expect(arrays.indices).toEqual([5, 0, 1, 1, 2, 3, 4, 5, 1, 1, 3, 4]);
  });
});
