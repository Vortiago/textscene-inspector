/**
 * The Control rect solve, a port of Godot 4.6.3's `Control` layout math
 * (`scene/gui/control.cpp`). Phase 1 finds combined minimum sizes bottom-up. Phase 2 assigns
 * rects top-down: free Controls anchor against their parent's rect, and container children take
 * a registered `ContainerLayoutFn`'s. An unregistered type has minimum `(0, 0)` and imposes no layout.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { ZERO_RECT, type Rect2 } from '../../../godot/math/rect2';
import type { LiveNode } from '../../../resources/liveNode';
import {
  controlLayoutOrder,
  controlProps,
  isLaidOutChild,
  sortableView,
  withChildren,
  type SolveNode,
} from './solveTree';
import type { NativeTheme } from './nativeTheme';
import { tentativeRects, type TentativeRects } from './tentativeRects';
import {
  controlSolverRegistry,
  type ContainerLayoutResult,
  type EnteredControl,
  type SolveContext,
  type TextMeasurer,
} from './solverRegistry';
import type { SealedHandoff } from './solveHandoff';
import { askedGroups, withUnaskedMinimums } from './askedGroups';
import { atFirstMeasure, outOfTree, withProjectTheme } from './outOfTree';
import { internalControlsOf, placeInternalControls } from './internalControls';
import { resolveControlLayout, type ControlLayoutOrder } from '../controlAnchors.js';
import { type Vector2, VECTOR2_ZERO, vector2Max } from '../../../godot/math/vector.js';
import { perObject } from '@textscene/utils/perObject';
import { GrowDirection } from '../../../godot/scene/control.js';

export interface SolvedControl {
  rect: Rect2;
  minSize: Vector2;
  /**
   * The **solve handoff** this node's `ContainerLayoutFn` sealed for its children,
   * such as a split's dragger position, or `undefined`. Only the producing slice's
   * channel opens it. A `MinimumSizeFn` produces none: what it could hand over is
   * pure in `(n, theme)`, so both sides call a share (`solveHandoff.ts`).
   */
  meta?: SealedHandoff;
  /** The scale the parent's layout wrote onto this node, or `undefined` to keep the authored one. */
  scale?: Vector2;
  /**
   * True when the parent's layout reset this node to rotation 0 and scale 1, as
   * `Container::fit_child_in_rect` does.
   */
  resetsChildTransform?: boolean;
}

/** The solved rect of each of `children`, by path, for the painter of their parent. Zero for one the solve missed. */
export function childRectsOf(
  children: readonly SolveNode[],
  solved: ReadonlyMap<string, SolvedControl>
): ReadonlyMap<string, Rect2> {
  return new Map(children.map((child) => [child.path, solved.get(child.path)?.rect ?? ZERO_RECT]));
}

// --- Anchors ---------------------------------------------------------------

/**
 * `Control::_size_changed`'s anchor arm (`control.cpp:1760-1771`):
 * `edge_pos[i] = offset[i] + anchor[i] * area`. Only `parentRect`'s size enters,
 * since `get_anchorable_rect` (`:1563-1566`) is `Rect2(Point2(), size)`, so every
 * rect is parent-relative. {@link mirrorRectRtl} is the RTL arm, after the floor.
 */
function computeAnchoredRect(
  anchors: [number, number, number, number],
  offsets: [number, number, number, number],
  parentRect: Rect2
): Rect2 {
  const [al, at, ar, ab] = anchors;
  const [offsetLeft, offsetTop, offsetRight, offsetBottom] = offsets;

  const left = offsetLeft + al * parentRect.w;
  const top = offsetTop + at * parentRect.h;
  const right = offsetRight + ar * parentRect.w;
  const bottom = offsetBottom + ab * parentRect.h;

  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Resolves `n`'s anchors, offsets and grow direction once (`resolveControlLayout`,
 * ADR-0035), so `presetTimeMinimumSize`, an unmemoised `MinimumSizeFn` run per
 * applied preset or `layout_mode` reset, never runs twice for one node.
 */
function resolveNodeLayout(n: SolveNode, ctx: SolveContext, orderedKeys: ControlLayoutOrder) {
  const layout = resolveControlLayout(controlProps(n), orderedKeys, () => presetTimeMinimumSize(n, ctx));
  const shift = (n.node as LiveNode).controlPositionShift;
  return shift ? { ...layout, offsets: shiftedOffsets(layout.offsets, shift) } : layout;
}

/**
 * `set_position` keeps the size (`control.cpp:1436-1453`), so every offset moves by the same amount.
 * A scene tile's layer moves its Control root after the file sets it, before the minimum-size floor.
 */
function shiftedOffsets([left, top, right, bottom]: readonly number[], { x, y }: Vector2) {
  return [left! + x, top! + y, right! + x, bottom! + y] as [number, number, number, number];
}

// --- Minimum-size floor + grow direction ------------------------------------

/**
 * `Control::_size_changed`'s floor (`control.cpp:1773-1797`) clamps a size up to
 * the combined minimum. `GROW_DIRECTION_END`, the default (`control.h:209-210`),
 * keeps the position. `BEGIN` shifts back by the whole shortfall, and `BOTH` by half.
 */
function floorAtMinimumSize(
  rect: Rect2,
  minSize: Vector2,
  growHorizontal: number,
  growVertical: number
): Rect2 {
  let { x, y, w, h } = rect;

  if (minSize.x > w) {
    if (growHorizontal === GrowDirection.GROW_DIRECTION_BEGIN) x += w - minSize.x;
    else if (growHorizontal === GrowDirection.GROW_DIRECTION_BOTH) x += 0.5 * (w - minSize.x);
    w = minSize.x;
  }
  if (minSize.y > h) {
    if (growVertical === GrowDirection.GROW_DIRECTION_BEGIN) y += h - minSize.y;
    else if (growVertical === GrowDirection.GROW_DIRECTION_BOTH) y += 0.5 * (h - minSize.y);
    h = minSize.y;
  }

  return { x, y, w, h };
}

/**
 * `Control::_size_changed`'s RTL arm (`control.cpp:1785-1787`). The anchorable rect
 * starts at the origin (`control.cpp:1563-1566`), as a root's visible rect does, so
 * only the parent's width appears. It runs after the floor: the height arm between
 * them (`:1775-1797`) touches neither `x` nor `w`.
 */
export function mirrorRectRtl(rect: Rect2, parentWidth: number): Rect2 {
  return { ...rect, x: mirrorX(rect.x, rect.w, parentWidth) };
}

/** The left edge of a span of `width` at `x`, mirrored inside a parent `parentWidth` wide. */
export function mirrorX(x: number, width: number, parentWidth: number): number {
  return parentWidth - x - width;
}

/**
 * The whole viewport, which a `CanvasLayer` boundary takes wherever it sits: as a
 * `Node`, it leaves a null `data.parent_canvas_item` (`control.cpp:685-711`).
 * `originX` and `originY` are the boundary's parent's absolute top-left, so
 * subtracting them puts the parent-relative rect at the viewport origin.
 */
function canvasBoundaryRect(originX: number, originY: number, viewport: Rect2): Rect2 {
  return { x: viewport.x - originX, y: viewport.y - originY, w: viewport.w, h: viewport.h };
}

/** Past a non-Control `CanvasItem`, a node anchors on zero (`control.cpp:685`, `canvas_item.h:414`). */
function parentAnchorableRect(n: SolveNode, parentRect: Rect2): Rect2 {
  // `Control::get_anchorable_rect` is `Rect2(Point2(), get_size())`
  // (`control.cpp:1563-1566`); the position never enters the anchor formula.
  return n.skippedTransform ? ZERO_RECT : parentRect;
}

// --- Phase 1: combined minimum size ------------------------------------------

/**
 * A `ContainerLayoutFn`'s result, normalised. `'rects' in result`, not
 * `instanceof Map`: TS cannot narrow a `ReadonlyMap` with `instanceof`, and no
 * `Map` has a `rects` own property, so the test is exact.
 */
export function normalizeContainerLayoutResult(result: ReadonlyMap<string, Rect2> | ContainerLayoutResult): {
  rects: ReadonlyMap<string, Rect2>;
  meta: SealedHandoff | undefined;
  childScales: ReadonlyMap<string, Vector2> | undefined;
  resetsChildTransform: boolean;
} {
  if ('rects' in result) {
    return {
      rects: result.rects,
      meta: result.meta,
      childScales: result.childScales,
      resetsChildTransform: result.resetsChildTransform ?? true,
    };
  }
  return { rects: result, meta: undefined, childScales: undefined, resetsChildTransform: true };
}

/**
 * `Control::get_combined_minimum_size` (`control.cpp:1744-1758`):
 * `max(get_minimum_size(), custom_minimum_size)`. `get_minimum_size()` is the
 * registered type's own contribution (`(0, 0)` for an unregistered/leaf type).
 */
export function combinedMinimumSize(n: SolveNode, ctx: SolveContext): Vector2 {
  const typeFn = controlSolverRegistry.minimumSize(n.node.type);
  const typeMin = typeFn ? typeFn(sortableView(n), ctx) : { x: 0, y: 0 };
  const custom = controlProps(n).customMinimumSize ?? { x: 0, y: 0 };
  return vector2Max(typeMin, custom);
}

/** `get_minimum_size()` at the `anchors_preset`: the load sets the properties before it parents the node. */
function presetTimeMinimumSize(n: SolveNode, ctx: SolveContext): Vector2 {
  const typeFn = controlSolverRegistry.minimumSize(n.node.type);
  return typeFn ? typeFn(atPresetTime(n), ctx) : VECTOR2_ZERO;
}

// `packed_scene.cpp:492`, `packed_scene.cpp:541`
const atPresetTime = perObject((n: SolveNode) => atFirstMeasure(withProjectTheme(n)));

/** What a pass reads of the load, and of the passes before it. */
interface EarlierPasses extends Pick<SolveContext, 'tentativeRect' | 'entered'> {
  /** The minimum size of the first pass, or `undefined` for a node whose minimum reads an earlier rect. */
  keptMinimumSize?(n: SolveNode): Vector2 | undefined;
}

/**
 * A `SolveContext` whose `combinedMinimumSize` calls back into itself, so a
 * `MinimumSizeFn` or `ContainerLayoutFn` recursing into a child uses the floor's
 * function. A parameter, not a spread onto the result: the closure would still
 * read the inner `ctx`, which lacks `tentativeRect`.
 */
export function createSolveContext(
  theme: NativeTheme,
  measureText: TextMeasurer | null = null,
  { keptMinimumSize, ...earlierRects }: EarlierPasses = {},
  embedderSize?: Vector2
): SolveContext {
  const cache = new Map<string, Vector2>();
  const ctx: SolveContext = {
    theme,
    measureText,
    // Memoised per path for both phases: without it, nested containers recompute
    // each subtree once per ancestor level, and the walk turns quadratic.
    combinedMinimumSize: (n) => {
      const hit = cache.get(n.path) ?? keptMinimumSize?.(n);
      if (hit) return hit;
      const value = combinedMinimumSize(n, ctx);
      cache.set(n.path, value);
      return value;
    },
    ...earlierRects,
    embedderSize,
  };
  return ctx;
}

/** The paths whose minimum size, or one below it, reads an earlier rect, internal Controls included. */
function sizeDependentMinimumPaths(roots: readonly SolveNode[], theme: NativeTheme): ReadonlySet<string> {
  const paths = new Set<string>();
  const visit = (node: SolveNode): boolean => {
    const internals = internalControlsOf(node, theme).map((internal) => internal.node);
    const dependents = [...node.children, ...internals].filter(visit);
    const isDependent = dependents.length > 0 || controlSolverRegistry.readsTentativeRect(node);
    if (isDependent) paths.add(node.path);
    return isDependent;
  };
  roots.forEach(visit);
  return paths;
}

// --- Phase 2: top-down rect assignment ---------------------------------------

/**
 * Solves `n`'s own rect against `parentRect` on the free path
 * (`Control::_size_changed`), then dispatches its children.
 */
function solveFree(
  n: SolveNode,
  parentRect: Rect2,
  /** `parentRect`'s top-left in viewport coordinates, for `canvasBoundaryRect`. */
  origin: Vector2,
  viewport: Rect2,
  ctx: SolveContext,
  out: Map<string, SolvedControl>
): void {
  const minSize = ctx.combinedMinimumSize(n);
  let rect: Rect2;
  if (controlSolverRegistry.isCanvasBoundary(n.node.type)) {
    rect = canvasBoundaryRect(origin.x, origin.y, viewport);
  } else {
    const layout = resolveNodeLayout(n, ctx, controlLayoutOrder(n));
    const anchorable = parentAnchorableRect(n, parentRect);
    rect = floorAtMinimumSize(
      computeAnchoredRect(layout.anchors, layout.offsets, anchorable),
      minSize,
      layout.growHorizontal,
      layout.growVertical
    );
    if (n.rtl) rect = mirrorRectRtl(rect, anchorable.w);
  }
  out.set(n.path, { rect, minSize });
  dispatchChildren(n, rect, { x: origin.x + rect.x, y: origin.y + rect.y }, viewport, ctx, out);
}

/** Gives `n`'s authored children, then its internal Controls, their rects. */
function dispatchChildren(
  n: SolveNode,
  rect: Rect2,
  /** `n`'s own top-left in viewport coordinates, for `canvasBoundaryRect`. */
  origin: Vector2,
  viewport: Rect2,
  ctx: SolveContext,
  out: Map<string, SolvedControl>
): void {
  dispatchAuthoredChildren(n, rect, origin, viewport, ctx, out);
  dispatchInternalControls(n, rect, origin, viewport, ctx, out);
}

/** A child without a rect from the `ContainerLayoutFn` of `n` was not sorted, so it keeps its own anchors. */
function dispatchAuthoredChildren(
  n: SolveNode,
  rect: Rect2,
  /** `n`'s own top-left in viewport coordinates, for `canvasBoundaryRect`. */
  origin: Vector2,
  viewport: Rect2,
  ctx: SolveContext,
  out: Map<string, SolvedControl>
): void {
  const containerFn = controlSolverRegistry.containerLayout(n.node.type);

  if (!containerFn) {
    for (const child of n.children) {
      solveFree(child, rect, origin, viewport, ctx, out);
    }
    return;
  }

  const laidOut: SolveNode[] = [];
  const unplaced: SolveNode[] = [];
  for (const child of n.children) (isLaidOutChild(n, child) ? laidOut : unplaced).push(child);

  const childEntries = laidOut.map((child) => ({
    node: child,
    minSize: ctx.combinedMinimumSize(child),
  }));
  // No container registers chrome yet; one that does insets its own content
  // rect before calling its ContainerLayoutFn.
  const {
    rects: childRects,
    meta: containerMeta,
    childScales,
    resetsChildTransform,
  } = normalizeContainerLayoutResult(containerFn(sortableView(n), childEntries, rect, ctx));

  for (const child of unplaced) solveFree(child, rect, origin, viewport, ctx, out);

  // The caller has already recorded `n`, so the handoff is patched in.
  if (containerMeta !== undefined) {
    const existing = out.get(n.path);
    if (existing) out.set(n.path, { ...existing, meta: containerMeta });
  }

  for (const { node: child, minSize } of childEntries) {
    const assigned = childRects.get(child.path);
    if (!assigned) {
      solveFree(child, rect, origin, viewport, ctx, out);
      continue;
    }
    // `fit_child_in_rect` ends in `Control::set_rect`, whose `_size_changed`
    // (control.cpp:1531-1541,1760-1797) re-floors at the child's full-precision
    // minimum, whatever a cell rounded to. It lives here, not in each port:
    // `container.cpp` never names it.
    const childRect = controlSolverRegistry.isCanvasBoundary(child.node.type)
      ? canvasBoundaryRect(origin.x, origin.y, viewport)
      : setRect(child, assigned, minSize, rect.w, ctx);
    out.set(child.path, {
      rect: childRect,
      minSize,
      scale: childScales?.get(child.path),
      resetsChildTransform,
    });
    dispatchChildren(
      child,
      childRect,
      { x: origin.x + childRect.x, y: origin.y + childRect.y },
      viewport,
      ctx,
      out
    );
  }
}

/**
 * `Control::set_rect` with `assigned`, in a parent `parentWidth` wide: its `_compute_offsets`
 * un-mirrors the x it was handed (`control.cpp:906-909`), so the mirror of `_size_changed` puts a
 * fitting child straight back. Only a child that outgrows its rect moves, and then its grow
 * direction is mirrored too.
 */
function setRect(
  child: SolveNode,
  assigned: Rect2,
  minSize: Vector2,
  parentWidth: number,
  ctx: SolveContext
): Rect2 {
  const layout = resolveNodeLayout(child, ctx, controlLayoutOrder(child));
  const unmirrored = child.rtl ? mirrorRectRtl(assigned, parentWidth) : assigned;
  const floored = floorAtMinimumSize(unmirrored, minSize, layout.growHorizontal, layout.growVertical);
  return child.rtl ? mirrorRectRtl(floored, parentWidth) : floored;
}

/**
 * Gives `n`'s internal Controls their rects. Its class places the top-level ones, as
 * `AcceptDialog::_update_child_rects` does with `set_position` and `set_size`, which end in the
 * same floor. The Controls below them solve as any Control's children do.
 */
function dispatchInternalControls(
  n: SolveNode,
  rect: Rect2,
  origin: Vector2,
  viewport: Rect2,
  ctx: SolveContext,
  out: Map<string, SolvedControl>
): void {
  for (const { node, rect: assigned, meta } of placeInternalControls(n, rect, ctx)) {
    const minSize = ctx.combinedMinimumSize(node);
    const internalRect = setRect(node, assigned, minSize, rect.w, ctx);
    out.set(node.path, { rect: internalRect, minSize, meta });
    const internalOrigin = { x: origin.x + internalRect.x, y: origin.y + internalRect.y };
    dispatchChildren(node, internalRect, internalOrigin, viewport, ctx, out);
  }
}

/** Solves every Control under `roots` once. */
function solvePass(
  roots: readonly SolveNode[],
  viewport: Rect2,
  ctx: SolveContext
): ReadonlyMap<string, SolvedControl> {
  // A root's rect is relative to the viewport, so the absolute walk starts at the viewport's own top-left.
  const rootOrigin: Vector2 = { x: viewport.x, y: viewport.y };
  const out = new Map<string, SolvedControl>();
  for (const root of roots) {
    solveFree(root, viewport, rootOrigin, viewport, ctx, out);
  }
  return out;
}

/** Enters each Control of `paths` into the tree. Few sizes are read, so each waits for its first read. */
function enterTree(
  roots: readonly SolveNode[],
  paths: ReadonlySet<string>,
  viewport: Rect2,
  ctx: SolveContext
): ReadonlyMap<string, EnteredControl> {
  const entered = new Map<string, EnteredControl>();
  const enteringMinimumSize = enteringMinimumSizeIn(ctx);
  const enter = (n: SolveNode, parentRect: () => Rect2): void => {
    if (!paths.has(n.path)) return;
    const extent = measuredOnce(() => anchoredExtent(n, parentRect, viewport, ctx));
    // `container.cpp:139`
    const rect = measuredOnce(() => rectOfSize(vector2Max(extent(), enteringMinimumSize(n))));
    entered.set(n.path, { extent, rect });
    for (const child of n.children) enter(child, rect);
  };
  for (const root of roots) enter(root, () => viewport);
  return entered;
}

function measuredOnce<T>(measure: () => T): () => T {
  let measured: { value: T } | undefined;
  return () => (measured ??= { value: measure() }).value;
}

const rectOfSize = ({ x, y }: Vector2): Rect2 => ({ ...ZERO_RECT, w: x, h: y });

/** Measures a Control as it enters the tree, which its children and internal Controls do after it. */
function enteringMinimumSizeIn({
  theme,
  measureText,
  embedderSize,
}: SolveContext): (n: SolveNode) => Vector2 {
  const waiting = createSolveContext(theme, measureText, {}, embedderSize);
  const entering: SolveContext = {
    ...waiting,
    combinedMinimumSize: (child) => waiting.combinedMinimumSize(outOfTree(child)),
  };
  // `node.cpp:349`
  return (n) => combinedMinimumSize(withChildren(n, n.children.map(outOfTree)), entering);
}

/** The size the anchors of `n` give, which takes the parent only where they stretch `n`. */
function anchoredExtent(n: SolveNode, parentRect: () => Rect2, viewport: Rect2, ctx: SolveContext): Vector2 {
  if (controlSolverRegistry.isCanvasBoundary(n.node.type)) return { x: viewport.w, y: viewport.h };
  const { anchors, offsets } = resolveNodeLayout(n, ctx, controlLayoutOrder(n));
  const [left, top, right, bottom] = anchors;
  const isStretched = left !== right || top !== bottom;
  const anchorable = isStretched ? parentAnchorableRect(n, parentRect()) : ZERO_RECT;
  const { w, h } = computeAnchoredRect(anchors, offsets, anchorable);
  return { x: w, y: h };
}

/** Bounds a layout that grows without end. Godot fills its message queue on one until it crashes. */
const MAX_REPEATED_PASSES = 32;

/** Solves every Control under `roots`, again while a minimum size reads a rect that the last pass changed. */
export function solveControlTree(
  roots: readonly SolveNode[],
  viewport: Rect2,
  ctx: SolveContext
): ReadonlyMap<string, SolvedControl> {
  const sizeDependent = sizeDependentMinimumPaths(roots, ctx.theme);
  if (sizeDependent.size === 0) return solvePass(roots, viewport, ctx);

  let enteredControls: ReadonlyMap<string, EnteredControl> | undefined;
  const entered = (n: SolveNode) =>
    (enteredControls ??= enterTree(roots, sizeDependent, viewport, ctx)).get(n.path);
  const passContext = (earlier: EarlierPasses) =>
    createSolveContext(ctx.theme, ctx.measureText, { entered, ...earlier }, ctx.embedderSize);
  const loading = passContext({});
  const keptMinimumSize = (n: SolveNode) =>
    sizeDependent.has(n.path) ? undefined : loading.combinedMinimumSize(n);

  const passes: { read: TentativeRects; solved: ReadonlyMap<string, SolvedControl> }[] = [];
  const groups = askedGroups(roots, ctx.theme);
  let measured = loading;
  let solved = solvePass(roots, viewport, measured);
  while (passes.length < MAX_REPEATED_PASSES) {
    const read = tentativeRects(solved);
    const next = passContext({ tentativeRect: read.rectOf, keptMinimumSize });
    measured = withUnaskedMinimums(groups, passes.length + 2, measured, next);
    solved = solvePass(roots, viewport, measured);
    passes.push({ read, solved });
    // The next pass would repeat the one found: the last one once the layout settles, else one of a cycle.
    // eslint-disable-next-line work/no-nested-scan -- `passes` holds at most `MAX_REPEATED_PASSES` entries.
    const repeated = passes.find((pass) => pass.read.holdIn(solved));
    if (repeated) return repeated.solved;
  }
  return solved;
}
