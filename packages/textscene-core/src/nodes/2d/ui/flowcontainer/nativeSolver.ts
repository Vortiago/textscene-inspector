/**
 * FlowContainer's native rect solve, ported from `_resort` and `get_minimum_size`
 * (`scene/gui/flow_container.cpp`) with `Container::fit_child_in_rect` (`scene/gui/container.cpp:95-128`).
 * `_resort` works in `int`, `Size2i` and `Vector2i`, so each float truncates toward zero: `Math.trunc`,
 * not `Math.floor`, which differs where an overflowing line makes `stretch_avail` negative.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { isZeroApprox } from '../../../../godot/math/math';
import type { ControlProperties } from '../control/types';
import type { FlowContainerProperties } from './types';
import type { TextureRectProperties } from '../texturerect/types';
import { ZERO_RECT, type Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { measuredRect } from '../../../../r3f/controls/native/measuredRect';
import {
  controlSolverRegistry,
  type ContainerLayoutFn,
  type MinimumSizeFn,
} from '../../../../r3f/controls/native/solverRegistry';
import { fitChildInRect, hasFlag, isSortableControl, isSortableInTree } from '../shared/fitChildInRect';
import type { Vector2 } from '../../../../godot/math/vector';
import { ContainerAlignment } from '../../../../godot/scene/container';
import { DEFAULT_SIZE_FLAGS, DEFAULT_STRETCH_RATIO, SizeFlags } from '../../../../godot/scene/control';
import { FlowContainerLastWrapAlignment, TextureRectExpandMode } from '../../../../godot/scene/gui';

const LAST_WRAP_ALIGNMENT_BEGIN = 1;
const LAST_WRAP_ALIGNMENT_CENTER = 2;
const LAST_WRAP_ALIGNMENT_END = 3;

function props(n: SolveNode): FlowContainerProperties {
  return n.node.properties as FlowContainerProperties;
}

function hFlagsOf(n: SolveNode): number {
  return (n.node.properties as ControlProperties).sizeFlagsHorizontal ?? DEFAULT_SIZE_FLAGS;
}

function vFlagsOf(n: SolveNode): number {
  return (n.node.properties as ControlProperties).sizeFlagsVertical ?? DEFAULT_SIZE_FLAGS;
}

function stretchRatioOf(n: SolveNode): number {
  return (n.node.properties as ControlProperties).sizeFlagsStretchRatio ?? DEFAULT_STRETCH_RATIO;
}

/**
 * One solver serves all three types. `HFlowContainer` and `VFlowContainer` fix `vertical` in
 * their constructors and hide the property (`flow_container.h:99-113`), so their type name decides.
 */
function orientationOf(n: SolveNode): boolean {
  if (n.node.type === 'HFlowContainer') return false;
  if (n.node.type === 'VFlowContainer') return true;
  return props(n).vertical === true;
}

// The shared line-wrap pass (flow_container.cpp:65-129).

interface ChildMsc {
  /** Combined minimum size, truncated to `Size2i` (`:72`). */
  msc: Vector2;
  /** The child's size flags on the main axis have `SIZE_EXPAND`. */
  mainExpand: boolean;
  stretchRatio: number;
}

interface LineData {
  childCount: number;
  minLineHeight: number;
  minLineLength: number;
  stretchAvail: number;
  stretchRatioTotal: number;
  isFilled: boolean;
}

/**
 * The first pass of `FlowContainer::_resort` (`flow_container.cpp:65-129`): one `LineData`
 * per wrapped line, and `cached_size` (`:262`). The wrap check also runs on an empty line,
 * so a first child wider than the container pushes an empty line before its own, as
 * Godot does.
 */
function computeLines(
  children: readonly ChildMsc[],
  vertical: boolean,
  hSep: number,
  vSep: number,
  currentContainerSize: number
): { lines: LineData[]; cachedSize: number } {
  const lines: LineData[] = [];
  let ofsX = 0;
  let ofsY = 0;
  let lineHeight = 0;
  let lineLength = 0;
  let lineStretchRatioTotal = 0;
  let childrenInCurrentLine = 0;
  let lastMsc: Vector2 | null = null;

  const pushLine = (isFilled: boolean) => {
    lines.push({
      childCount: childrenInCurrentLine,
      minLineHeight: lineHeight,
      minLineLength: lineLength,
      stretchAvail: currentContainerSize - lineLength,
      stretchRatioTotal: lineStretchRatioTotal,
      isFilled,
    });
  };

  for (const child of children) {
    if (vertical) {
      if (childrenInCurrentLine > 0) ofsY += vSep;
      if (ofsY + child.msc.y > currentContainerSize) {
        lineLength = ofsY - vSep;
        pushLine(true);
        ofsX += lineHeight + hSep;
        ofsY = 0;
        lineHeight = 0;
        lineStretchRatioTotal = 0;
        childrenInCurrentLine = 0;
      }
      lineHeight = Math.max(lineHeight, child.msc.x);
      if (child.mainExpand) lineStretchRatioTotal += child.stretchRatio;
      ofsY += child.msc.y;
    } else {
      if (childrenInCurrentLine > 0) ofsX += hSep;
      if (ofsX + child.msc.x > currentContainerSize) {
        lineLength = ofsX - hSep;
        pushLine(true);
        ofsY += lineHeight + vSep;
        ofsX = 0;
        lineHeight = 0;
        lineStretchRatioTotal = 0;
        childrenInCurrentLine = 0;
      }
      lineHeight = Math.max(lineHeight, child.msc.y);
      if (child.mainExpand) lineStretchRatioTotal += child.stretchRatio;
      ofsX += child.msc.x;
    }

    lastMsc = child.msc;
    childrenInCurrentLine++;
  }

  lineLength = vertical ? ofsY : ofsX;
  let isFilled = false;
  if (lastMsc !== null) {
    isFilled = vertical ? ofsY + lastMsc.y > currentContainerSize : ofsX + lastMsc.x > currentContainerSize;
  }
  pushLine(isFilled);

  const cachedSize = (vertical ? ofsX : ofsY) + lineHeight;
  return { lines, cachedSize };
}

function buildChildMscs(
  entries: readonly { node: SolveNode; minSize: Vector2 }[],
  vertical: boolean
): ChildMsc[] {
  return entries.map(({ node, minSize }) => ({
    msc: { x: Math.trunc(minSize.x), y: Math.trunc(minSize.y) },
    mainExpand: hasFlag(vertical ? vFlagsOf(node) : hFlagsOf(node), SizeFlags.EXPAND),
    stretchRatio: stretchRatioOf(node),
  }));
}

/**
 * `FlowContainer::get_minimum_size` (`flow_container.cpp:267-289`): the main axis is
 * the widest child minimum, and the cross axis is `cached_size`. With no sortable
 * child both are 0.
 */
const flowContainerMinimumSize: MinimumSizeFn = (n, ctx) => {
  const vertical = orientationOf(n);
  const sortable = n.children.filter(isSortableControl);
  if (sortable.length === 0) return { x: 0, y: 0 };

  const hSep = requiredThemeItem(n.constants, 'h_separation');
  const vSep = requiredThemeItem(n.constants, 'v_separation');

  let mainAxisMax = 0;
  const childMscs: ChildMsc[] = [];
  for (const child of sortable) {
    const s = ctx.combinedMinimumSize(child);
    const msc = { x: Math.trunc(s.x), y: Math.trunc(s.y) };
    mainAxisMax = Math.max(mainAxisMax, vertical ? msc.y : msc.x);
    childMscs.push({
      msc,
      mainExpand: hasFlag(vertical ? vFlagsOf(child) : hFlagsOf(child), SizeFlags.EXPAND),
      stretchRatio: stretchRatioOf(child),
    });
  }

  const tentative = ctx.tentativeRect?.(n);
  const isBeforeFirstSort = !tentative && ctx.entered !== undefined;
  // `flow_container.cpp:47`, `flow_container.cpp:262`
  if (isBeforeFirstSort || !sortable.some(isSortableInTree)) {
    return vertical ? { x: 0, y: mainAxisMax } : { x: mainAxisMax, y: 0 };
  }
  // A minimum size that is asked for alone, with no solve, has no width to wrap at.
  const currentContainerSize = tentative
    ? Math.trunc(vertical ? tentative.h : tentative.w)
    : Number.POSITIVE_INFINITY;

  const { cachedSize } = computeLines(childMscs, vertical, hSep, vSep, currentContainerSize);

  return vertical ? { x: cachedSize, y: mainAxisMax } : { x: mainAxisMax, y: cachedSize };
};

controlSolverRegistry.registerMinimumSize('FlowContainer', flowContainerMinimumSize);
controlSolverRegistry.registerMinimumSize('HFlowContainer', flowContainerMinimumSize);
controlSolverRegistry.registerMinimumSize('VFlowContainer', flowContainerMinimumSize);
controlSolverRegistry.registerSizeDependentMinimum('FlowContainer');
controlSolverRegistry.registerSizeDependentMinimum('HFlowContainer');
controlSolverRegistry.registerSizeDependentMinimum('VFlowContainer');

/**
 * The alignment offset of the first child of a line with no expanding child
 * (`flow_container.cpp:159-205`). `last_wrap_alignment` applies only to the last line:
 * every other line is pushed with `is_filled = true`.
 */
function alignmentOffset(
  alignment: number,
  lastWrapAlignment: number,
  lineData: LineData,
  currentLineIdx: number,
  priorStretchAvail: number
): number {
  const isNotFirstLineAndNotFilled = currentLineIdx !== 0 && !lineData.isFilled;

  switch (alignment) {
    case ContainerAlignment.ALIGNMENT_BEGIN:
      if (lastWrapAlignment !== FlowContainerLastWrapAlignment.INHERIT && isNotFirstLineAndNotFilled) {
        if (lastWrapAlignment === LAST_WRAP_ALIGNMENT_END) {
          return lineData.stretchAvail - priorStretchAvail;
        }
        if (lastWrapAlignment === LAST_WRAP_ALIGNMENT_CENTER) {
          return Math.trunc((lineData.stretchAvail - priorStretchAvail) * 0.5);
        }
      }
      return 0;
    case ContainerAlignment.ALIGNMENT_CENTER:
      if (
        lastWrapAlignment !== FlowContainerLastWrapAlignment.INHERIT &&
        lastWrapAlignment !== LAST_WRAP_ALIGNMENT_CENTER &&
        isNotFirstLineAndNotFilled
      ) {
        return lastWrapAlignment === LAST_WRAP_ALIGNMENT_END
          ? Math.trunc(lineData.stretchAvail - priorStretchAvail * 0.5)
          : Math.trunc(priorStretchAvail * 0.5);
      }
      return Math.trunc(lineData.stretchAvail * 0.5);
    case ContainerAlignment.ALIGNMENT_END:
      if (
        lastWrapAlignment !== FlowContainerLastWrapAlignment.INHERIT &&
        lastWrapAlignment !== LAST_WRAP_ALIGNMENT_END &&
        isNotFirstLineAndNotFilled
      ) {
        return lastWrapAlignment === LAST_WRAP_ALIGNMENT_BEGIN
          ? priorStretchAvail
          : Math.trunc(priorStretchAvail + (lineData.stretchAvail - priorStretchAvail) * 0.5);
      }
      return lineData.stretchAvail;
    default:
      return 0;
  }
}

// `flow_container.cpp:212`
const FITTED_EXPAND_MODES: ReadonlySet<number | undefined> = new Set([
  TextureRectExpandMode.EXPAND_FIT_WIDTH,
  TextureRectExpandMode.EXPAND_FIT_WIDTH_PROPORTIONAL,
  TextureRectExpandMode.EXPAND_FIT_HEIGHT,
  TextureRectExpandMode.EXPAND_FIT_HEIGHT_PROPORTIONAL,
]);

function isFittedTextureRect({ node }: SolveNode): boolean {
  return (
    node.type === 'TextureRect' &&
    FITTED_EXPAND_MODES.has((node.properties as TextureRectProperties).expandMode)
  );
}

// `flow_container.cpp:45`
const flowContainerLayout: ContainerLayoutFn = (n, children, contentRect, ctx) => {
  const vertical = orientationOf(n);
  const hSep = requiredThemeItem(n.constants, 'h_separation');
  const vSep = requiredThemeItem(n.constants, 'v_separation');
  const alignment = props(n).alignment ?? ContainerAlignment.ALIGNMENT_BEGIN;
  const lastWrapAlignment = props(n).lastWrapAlignment ?? FlowContainerLastWrapAlignment.INHERIT;
  const reverseFill = props(n).reverseFill === true;
  const rtl = n.rtl;

  const sortable = children.filter(({ node }) => isSortableInTree(node));
  const out = new Map<string, Rect2>();
  if (sortable.length === 0) return out;

  const currentContainerSize = Math.trunc(vertical ? contentRect.h : contentRect.w);
  const childMscs = buildChildMscs(sortable, vertical);
  const { lines } = computeLines(childMscs, vertical, hSep, vSep, currentContainerSize);

  let ofsX = 0;
  let ofsY = 0;
  let currentLineIdx = 0;
  let childIdxInLine = 0;

  sortable.forEach(({ node: child, minSize }, index) => {
    let lineData = lines[currentLineIdx]!;
    if (childIdxInLine >= lineData.childCount) {
      currentLineIdx++;
      childIdxInLine = 0;
      if (vertical) {
        ofsX += lineData.minLineHeight + hSep;
        ofsY = 0;
      } else {
        ofsX = 0;
        ofsY += lineData.minLineHeight + vSep;
      }
      lineData = lines[currentLineIdx]!;
    }

    if (childIdxInLine === 0 && isZeroApprox(lineData.stretchRatioTotal)) {
      const priorStretchAvail =
        currentLineIdx !== 0 && !lineData.isFilled ? lines[currentLineIdx - 1]!.stretchAvail : 0;
      const ofs = alignmentOffset(alignment, lastWrapAlignment, lineData, currentLineIdx, priorStretchAvail);
      if (vertical) ofsY += ofs;
      else ofsX += ofs;
    }

    const msc = childMscs[index]!.msc;
    let childW = msc.x;
    let childH = msc.y;

    // `flow_container.cpp:219`
    if (lines.length > 1 && isFittedTextureRect(child)) {
      const { w, h } = measuredRect(child, ctx) ?? ZERO_RECT;
      childW = Math.trunc(w);
      childH = Math.trunc(h);
    } else if (vertical) {
      const hFlags = hFlagsOf(child);
      if (
        hasFlag(hFlags, SizeFlags.FILL) ||
        hasFlag(hFlags, SizeFlags.SHRINK_CENTER) ||
        hasFlag(hFlags, SizeFlags.SHRINK_END)
      ) {
        childW = lineData.minLineHeight;
      }
      if (hasFlag(vFlagsOf(child), SizeFlags.EXPAND) && !isZeroApprox(lineData.stretchRatioTotal)) {
        childH += Math.trunc(
          (lineData.stretchAvail * childMscs[index]!.stretchRatio) / lineData.stretchRatioTotal
        );
      }
    } else {
      const vFlags = vFlagsOf(child);
      if (
        hasFlag(vFlags, SizeFlags.FILL) ||
        hasFlag(vFlags, SizeFlags.SHRINK_CENTER) ||
        hasFlag(vFlags, SizeFlags.SHRINK_END)
      ) {
        childH = lineData.minLineHeight;
      }
      if (hasFlag(hFlagsOf(child), SizeFlags.EXPAND) && !isZeroApprox(lineData.stretchRatioTotal)) {
        childW += Math.trunc(
          (lineData.stretchAvail * childMscs[index]!.stretchRatio) / lineData.stretchRatioTotal
        );
      }
    }

    let rectX = ofsX;
    let rectY = ofsY;
    // flow_container.cpp:245-250: `reverse_fill` flips the cross axis and `rtl` flips X. On a
    // vertical flow both land on X, and `(rtl != reverse_fill) && vertical` (flow_container.cpp:248) cancels them.
    if (reverseFill && !vertical) rectY = contentRect.h - ofsY - childH;
    if ((rtl && !vertical) || (rtl !== reverseFill && vertical)) rectX = contentRect.w - ofsX - childW;

    out.set(
      child.path,
      fitChildInRect(
        { x: rectX, y: rectY, w: childW, h: childH },
        minSize,
        hFlagsOf(child),
        vFlagsOf(child),
        rtl
      )
    );

    if (vertical) ofsY += childH + vSep;
    else ofsX += childW + hSep;

    childIdxInLine++;
  });

  return out;
};

controlSolverRegistry.registerContainerLayout('FlowContainer', flowContainerLayout);
controlSolverRegistry.registerContainerLayout('HFlowContainer', flowContainerLayout);
controlSolverRegistry.registerContainerLayout('VFlowContainer', flowContainerLayout);
