/**
 * Resolves each `connections` entry to the two endpoints `GraphEdit::_update_connections` draws
 * between (`scene/gui/graph_edit.cpp:1614-1660`): a port position plus its node's `position_offset`,
 * times `zoom`. An endpoint that is not a GraphNode (`:1618,1623`) or has an out-of-range port
 * (`ERR_FAIL_INDEX_V`, `graph_node.cpp:1080-1123`) draws nothing, whatever `keep_alive` says.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { TextMeasurer } from '../../../../r3f/controls/native/solverRegistry.js';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree.js';
import type { NativeTheme } from '../../../../r3f/controls/native/nativeTheme.js';
import type { Rect2 } from '../../../../godot/math/rect2.js';
import type { GraphElementProperties } from '../graphelement/types.js';
import { graphNodePorts } from './connectionPorts.js';
import type { GraphEditProperties } from './types.js';
import { vector2Add, vector2Scaled, type Vector2 } from '../../../../godot/math/vector.js';
import { storedReal, storedVector2 } from '../../../../godot/math/real.js';
import type { Rgba } from '../../../../godot/math/math.js';

interface ResolvedConnectionEndpoint {
  // graph_edit.cpp:1652
  /** In the zoomed graph, before the scroll. */
  pos: Vector2;
  color: Rgba;
}

export interface ResolvedConnection {
  from: ResolvedConnectionEndpoint;
  to: ResolvedConnectionEndpoint;
}

function endpoint(
  portLocal: Vector2,
  positionOffset: Vector2,
  zoom: number,
  color: Rgba
): ResolvedConnectionEndpoint {
  const inGraph = storedVector2(vector2Add(portLocal, storedVector2(positionOffset)));
  return { pos: storedVector2(vector2Scaled(inGraph, zoom)), color };
}

export function resolveGraphEditConnections(
  graphEdit: SolveNode,
  childRects: ReadonlyMap<string, Rect2>,
  props: GraphEditProperties,
  theme: NativeTheme,
  measureText: TextMeasurer | null
): ResolvedConnection[] {
  const zoom = storedReal(props.zoom ?? 1);
  const byName = new Map(graphEdit.children.map((c) => [c.node.name, c]));

  const resolved: ResolvedConnection[] = [];
  for (const conn of props.connections) {
    const fromChild = byName.get(conn.fromNode);
    const toChild = byName.get(conn.toNode);
    if (!fromChild || !toChild) continue;
    const fromRect = childRects.get(fromChild.path);
    const toRect = childRects.get(toChild.path);
    if (!fromRect || !toRect) continue;

    const fromPorts = graphNodePorts(fromChild, { x: fromRect.w, y: fromRect.h }, theme, measureText);
    const toPorts = graphNodePorts(toChild, { x: toRect.w, y: toRect.h }, theme, measureText);
    if (!fromPorts || !toPorts) continue;
    const outputPort = fromPorts.outputs[conn.fromPort];
    const inputPort = toPorts.inputs[conn.toPort];
    if (!outputPort || !inputPort) continue;

    const fromOffset = (fromChild.node.properties as GraphElementProperties).positionOffset ?? { x: 0, y: 0 };
    const toOffset = (toChild.node.properties as GraphElementProperties).positionOffset ?? { x: 0, y: 0 };

    resolved.push({
      from: endpoint(outputPort.pos, fromOffset, zoom, outputPort.color),
      to: endpoint(inputPort.pos, toOffset, zoom, inputPort.color),
    });
  }
  return resolved;
}
