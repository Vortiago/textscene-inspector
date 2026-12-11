import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Line2D } from './Component';
import { mountedSlots, onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';
import { parseLine2D } from './parser';
import type { ParsedHeading } from '../../../parser/utils';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

function node(rawProps: Record<string, string>, name = 'Line'): TscnNode {
  const heading: ParsedHeading = { type: 'node', attributes: { name, type: 'Line2D' } };
  return {
    rawProperties: {},
    name,
    type: 'Line2D',
    children: [],
    properties: parseLine2D(heading, rawProps),
  };
}

const render = (n: TscnNode) => ReactThreeTestRenderer.create(<Line2D node={n} />);

/** The vertex arrays the line asks its canvas shader slot to draw. */
async function drawnArrays(n: TscnNode) {
  await render(n);
  const [command] = onlySlot().commands;
  if (command?.kind !== 'mesh') throw new Error(`expected a mesh command, got ${command?.kind}`);
  return command.arrays;
}

describe('<Line2D>', () => {
  it('draws a polyline primitive for a multi-point line', async () => {
    await render(node({ points: 'PackedVector2Array(0, 0, 100, 0, 100, 100)', width: '30.0' }));
    expect(onlySlot().commands).toHaveLength(1);
  });

  it('strokes each segment as a FULL quad (two triangles), not a half-ribbon', async () => {
    // 3 points → 2 segments, each a 4-vertex quad of 2 triangles. A non-indexed
    // quad draws one triangle, a half-ribbon, which the bounding-box and colour
    // assertions alone would accept.
    const arrays = await drawnArrays(
      node({ points: 'PackedVector2Array(0, 0, 100, 0, 100, 100)', width: '20.0' })
    );
    const triangles = arrays.indices ? arrays.indices.length / 3 : arrays.points.length / 3;
    expect(triangles).toBeGreaterThanOrEqual(4); // 2 segments × 2 triangles
  });

  it('colours the line by default_color', async () => {
    const arrays = await drawnArrays(
      node({ points: 'PackedVector2Array(0, 0, 100, 0)', default_color: 'Color(1, 0, 0, 1)' })
    );
    // `line_2d.cpp:306-310` hands `default_color` as the one array colour (`line_builder.cpp:123`).
    expect(arrays.colors).toEqual([{ r: 1, g: 0, b: 0, a: 1 }]);
  });

  it('keeps Godot +Y-down points', async () => {
    const arrays = await drawnArrays(node({ points: 'PackedVector2Array(0, 0, 0, 100)' }));
    // Width expands x, not y, on a vertical segment with no end caps.
    const ys = arrays.points.map(({ y }) => y);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, 100]);
  });

  it('draws nothing for empty points but keeps the group', async () => {
    const renderer = await render(node({ points: 'PackedVector2Array()' }));
    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAllByType('Group').length).toBeGreaterThan(0);
  });

  it('draws nothing for a single point (no segment to stroke)', async () => {
    await render(node({ points: 'PackedVector2Array(5, 5)' }));
    expect(mountedSlots()).toHaveLength(0);
  });
});
