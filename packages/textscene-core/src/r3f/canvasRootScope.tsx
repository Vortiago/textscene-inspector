/**
 * The scope a canvas root (`isCanvasRoot`) draws in: the canvas itself, not the node above it.
 * `_render_canvas_item_tree` culls each root from the canvas transform, `Color(1, 1, 1, 1)`,
 * `p_z = 0` and a null material owner (`servers/rendering/renderer_canvas_cull.cpp:70-83`),
 * the chain start `CanvasLayerScope` publishes one canvas further in.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type * as THREE from 'three';
import type { TscnNode } from '../parser/types.js';
import { isCanvasRoot } from './canvasPaintOrder.js';
import { CHAIN_START_PARENT, CanvasParentProvider } from './canvasItemPass/inheritedCanvasState.js';
import { FixedMatrixGroup } from './fixedMatrix';
import { CANVAS_ROOT_USER_DATA } from './canvasFrame';

/**
 * The three-space transform the `<CanvasItem2D>` groups accumulate since the last object whose
 * world matrix is written outright. A `CanvasLayer` mounts no transform in this walk and adds
 * nothing, so a canvas root beneath one still cancels the Node2D above the layer.
 */
const CanvasSpaceContext = createContext<THREE.Matrix4 | null>(null);
CanvasSpaceContext.displayName = 'CanvasSpaceContext';

/** The accumulated CanvasItem transform in force here, or `null` for none. */
export function useCanvasSpace(): THREE.Matrix4 | null {
  return useContext(CanvasSpaceContext);
}

export function CanvasSpaceProvider({
  value,
  children,
}: {
  value: THREE.Matrix4 | null;
  children: ReactNode;
}) {
  return <CanvasSpaceContext.Provider value={value}>{children}</CanvasSpaceContext.Provider>;
}

/**
 * Wraps a node's content, resetting the canvas scope when it parents at the
 * canvas. A node that nests normally gets no extra group or context. The node
 * applies it itself: an `instance=` node parses as `Node` until it merges (ADR-0013).
 */
export function CanvasRootScope({
  node,
  parentIsCanvasItem,
  children,
}: {
  node: TscnNode;
  parentIsCanvasItem: boolean;
  children: ReactNode;
}) {
  const ambient = useCanvasSpace();
  const isRoot = isCanvasRoot(node, parentIsCanvasItem);
  // Visibility still crosses into a top_level child: `_handle_visibility_change` propagates to
  // every CanvasItem child (`canvas_item.cpp:102-108`). So that root stays inside its ancestors'
  // groups, where an eye toggle and `visible = false` reach it, and cancels their transform with
  // this inverse. A root whose parent is no CanvasItem escaped them (`parentSpaceScope.tsx`).
  const inverse = useMemo(() => (isRoot && ambient ? ambient.clone().invert() : null), [isRoot, ambient]);
  if (!isRoot) return <>{children}</>;

  const scoped = (
    <CanvasSpaceProvider value={null}>
      <CanvasParentProvider value={CHAIN_START_PARENT}>{children}</CanvasParentProvider>
    </CanvasSpaceProvider>
  );

  // paint-order-safe: a bare transform group outside the item's own, which
  // carries the canvas key and so still decides `groupOrder` for its pixels.
  return inverse ? (
    <FixedMatrixGroup matrix={inverse} userData={CANVAS_ROOT_USER_DATA}>
      {scoped}
    </FixedMatrixGroup>
  ) : (
    scoped
  );
}
