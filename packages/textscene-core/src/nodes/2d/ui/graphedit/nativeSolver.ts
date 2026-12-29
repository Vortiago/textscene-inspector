/**
 * GraphEdit's native (WebGL canvas) rect solve: `GraphEdit::_update_scroll_offset`
 * (`scene/gui/graph_edit.cpp:435-462`), the only place Godot positions a GraphElement child, with
 * `set_position(position_offset * zoom - scroll_offset)`. No `MinimumSizeFn` is registered:
 * `GraphEdit` overrides no `get_minimum_size`, so `Control`'s `(0, 0)` holds.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { ControlProperties } from '../control/types';
import type { GraphElementProperties } from '../graphelement/types';
import { storedReal, storedVector2 } from '../../../../godot/math/real';
import type { Rect2 } from '../../../../godot/math/rect2';
import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';
import {
  controlSolverRegistry,
  type ContainerLayoutFn,
} from '../../../../r3f/controls/native/solverRegistry';
import { controlLayoutOrder } from '../../../../r3f/controls/native/solveTree';
import { anchoredRect, resolveControlLayout } from '../../../../r3f/controls/controlAnchors';
import type { GraphEditProperties } from './types';

const GRAPH_ELEMENT_TYPES = new Set(['GraphElement', 'GraphNode', 'GraphFrame']);

/**
 * `GraphEdit::_update_scroll_offset` (`:435-462`): the position of each GraphElement child, and its
 * scale `(zoom, zoom)` (`:446-451`, `:730`). GraphEdit is a plain `Control` (`graph_edit.h:114`), so
 * each child keeps its authored rotation and pivot: it registers a placement-only layout.
 */
const graphEditLayout: ContainerLayoutFn = (n, children, contentRect, ctx) => {
  const props = n.node.properties as GraphEditProperties;
  const zoom = storedReal(props.zoom ?? 1);
  const scrollOffset = storedVector2(props.scrollOffset ?? VECTOR2_ZERO);

  const rects = new Map<string, Rect2>();
  const childScales = new Map<string, Vector2>();
  const zoomScale = { x: zoom, y: zoom };
  for (const { node: child } of children) {
    const childProps = child.node.properties as ControlProperties;
    const layout = resolveControlLayout(childProps, controlLayoutOrder(child), () =>
      ctx.combinedMinimumSize(child)
    );
    // `Control::set_position(pos)` (no `keep_offsets`) keeps the anchored width
    // and height, so a GraphElement child overwrites only x/y below.
    // `dispatchChildren` floors the rect at the child's minimum size afterwards
    // (solverRegistry.ts), so no floor applies here.
    const natural = anchoredRect(layout.anchors, layout.offsets, contentRect);

    if (GRAPH_ELEMENT_TYPES.has(child.node.type)) {
      const { positionOffset = VECTOR2_ZERO } = child.node.properties as GraphElementProperties;
      const { x, y } = storedVector2(positionOffset);
      rects.set(child.path, {
        x: storedReal(storedReal(x * zoom) - scrollOffset.x),
        y: storedReal(storedReal(y * zoom) - scrollOffset.y),
        w: natural.w,
        h: natural.h,
      });
      childScales.set(child.path, zoomScale);
    } else {
      // `_update_scroll_offset` skips a non-GraphElement (`:441-444`), so it keeps its anchored rect.
      // A registered container's child never reaches `controlRectSolver.ts`'s own anchored path.
      rects.set(child.path, natural);
    }
  }
  return { rects, childScales, resetsChildTransform: false };
};

controlSolverRegistry.registerContainerLayout('GraphEdit', graphEditLayout);
