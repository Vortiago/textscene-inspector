import { describe, expect, it } from 'vitest';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { Rect2 } from '../../../../godot/math/rect2';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import type { GraphNodeSlot } from '../graphnode/types';
import '../../../../parser/TscnParser';
import '../../../../r3f/controls/index';
import type { GraphEditConnection, GraphEditProperties } from './types';
import { resolveGraphEditConnections } from './connectionEndpoints';

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

function slot(overrides: Partial<GraphNodeSlot>): GraphNodeSlot {
  return {
    leftEnabled: false,
    leftType: 0,
    leftColor: { r: 1, g: 1, b: 1, a: 1 },
    rightEnabled: false,
    rightType: 0,
    rightColor: { r: 1, g: 1, b: 1, a: 1 },
    drawStylebox: false,
    ...overrides,
  };
}

function leaf(name: string, minHeight: number): SolveNode {
  return {
    ...solveNode(),
    path: name,
    node: controlNode(name, 'Control', { name, customMinimumSize: { x: 0, y: minHeight } }),
  };
}

function graphNode(
  name: string,
  positionOffset: { x: number; y: number },
  slots: Map<number, GraphNodeSlot>,
  children: SolveNode[]
): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: name,
    node: controlNode(name, 'GraphNode', { name, title: '', positionOffset, slots }),
    children,
  });
}

describe('resolveGraphEditConnections (graph_edit.cpp:1614-1660 _update_connections)', () => {
  it('puts an endpoint at (portLocal + position_offset) * zoom, before the scroll', () => {
    const source = graphNode(
      'Source',
      { x: 40, y: 56 },
      new Map([[0, slot({ rightEnabled: true, rightColor: RED })]]),
      [leaf('Value', 20)]
    );
    const sink = graphNode(
      'Sink',
      { x: 220, y: 56 },
      new Map([[0, slot({ leftEnabled: true, leftColor: BLUE })]]),
      [leaf('Result', 20)]
    );
    const graphEdit: SolveNode = {
      ...solveNode(),
      path: 'G',
      node: controlNode('G', 'GraphEdit', { name: 'G' }),
      children: [source, sink],
    };

    const childRects: ReadonlyMap<string, Rect2> = new Map([
      ['Source', { x: 40 * 1.5 - 32, y: 56 * 1.5 - 16, w: 120, h: 80 }],
      ['Sink', { x: 220 * 1.5 - 32, y: 56 * 1.5 - 16, w: 120, h: 80 }],
    ]);

    const props = {
      zoom: 1.5,
      scrollOffset: { x: 32, y: 16 },
      connections: [{ fromNode: 'Source', fromPort: 0, toNode: 'Sink', toPort: 0 }] as GraphEditConnection[],
    } as GraphEditProperties;

    const resolved = resolveGraphEditConnections(graphEdit, childRects, props, nativeTheme(1), null);

    expect(resolved).toHaveLength(1);
    // Port local (120, 53), the hand-derived row of `connectionPorts.test.ts`: (120 + 40) * 1.5 = 240.
    expect(resolved[0]!.from).toEqual({ pos: { x: 240, y: 163.5 }, color: RED });
    // port local (0, 53); (0 + 220) * 1.5 = 330.
    expect(resolved[0]!.to).toEqual({ pos: { x: 330, y: 163.5 }, color: BLUE });
  });

  it('stores the zoomed endpoint, so 85 * 1.3 stays under the half pixel (graph_edit.cpp:1652)', () => {
    const nodeAt = (name: string, position: { x: number; y: number }, side: Partial<GraphNodeSlot>) =>
      graphNode(name, position, new Map([[0, slot(side)]]), [leaf('Value', 20)]);
    const source = nodeAt('Source', { x: -200, y: 0 }, { rightEnabled: true });
    const sink = nodeAt('Sink', { x: 85, y: 4.26 }, { leftEnabled: true });
    const graphEdit = {
      ...solveNode(),
      path: 'G',
      node: controlNode('G', 'GraphEdit', { name: 'G' }),
      children: [source, sink],
    };
    const childRects = new Map([source, sink].map(({ path }) => [path, { x: 0, y: 0, w: 120, h: 80 }]));
    const props = {
      zoom: 1.3,
      connections: [{ fromNode: 'Source', fromPort: 0, toNode: 'Sink', toPort: 0 }],
    } as GraphEditProperties;

    const [connection] = resolveGraphEditConnections(graphEdit, childRects, props, nativeTheme(1), null);
    expect(connection!.to.pos.x).toBe(Math.fround(85 * Math.fround(1.3)));
    expect(connection!.to.pos.x).toBeLessThan(110.5);
    expect(connection!.to.pos.y).toBe(Math.fround(Math.fround(53 + Math.fround(4.26)) * Math.fround(1.3)));
  });

  it('drops a connection whose endpoint node does not resolve (get_node_or_null returning null, no keep_alive path draws)', () => {
    const source = graphNode(
      'Source',
      { x: 0, y: 0 },
      new Map([[0, slot({ rightEnabled: true, rightColor: RED })]]),
      [leaf('Value', 20)]
    );
    const graphEdit: SolveNode = {
      ...solveNode(),
      path: 'G',
      node: controlNode('G', 'GraphEdit', { name: 'G' }),
      children: [source],
    };
    const childRects: ReadonlyMap<string, Rect2> = new Map([['Source', { x: 0, y: 0, w: 120, h: 80 }]]);
    const props = {
      connections: [
        { fromNode: 'Source', fromPort: 0, toNode: 'Missing', toPort: 0 },
      ] as GraphEditConnection[],
    } as GraphEditProperties;

    expect(resolveGraphEditConnections(graphEdit, childRects, props, nativeTheme(1), null)).toEqual([]);
  });

  it('drops a connection whose port index is out of range (ERR_FAIL_INDEX_V returning a null Vector2 draws nothing usable)', () => {
    const source = graphNode(
      'Source',
      { x: 0, y: 0 },
      new Map([[0, slot({ rightEnabled: true, rightColor: RED })]]),
      [leaf('Value', 20)]
    );
    const sink = graphNode(
      'Sink',
      { x: 100, y: 0 },
      new Map([[0, slot({ leftEnabled: true, leftColor: BLUE })]]),
      [leaf('Result', 20)]
    );
    const graphEdit: SolveNode = {
      ...solveNode(),
      path: 'G',
      node: controlNode('G', 'GraphEdit', { name: 'G' }),
      children: [source, sink],
    };
    const childRects: ReadonlyMap<string, Rect2> = new Map([
      ['Source', { x: 0, y: 0, w: 120, h: 80 }],
      ['Sink', { x: 100, y: 0, w: 120, h: 80 }],
    ]);
    const props = {
      connections: [{ fromNode: 'Source', fromPort: 3, toNode: 'Sink', toPort: 0 }] as GraphEditConnection[],
    } as GraphEditProperties;

    expect(resolveGraphEditConnections(graphEdit, childRects, props, nativeTheme(1), null)).toEqual([]);
  });
});
