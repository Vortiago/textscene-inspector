/** The draw-order keys of a canvas group: which a window collects and which are its owner's own. */

import type { CanvasRunKeys } from '../canvasItemState';

/**
 * The draw-order keys a group collects: its run's `[from, to)` without its own slot, which starts at
 * `own`, the key its rect draws at. A group culls every child before itself
 * (`renderer_canvas_cull.cpp:471-484`).
 */
export type CanvasGroupWindow = CanvasRunKeys;

/**
 * Whether `key` is in the slot of the group's own pixels: its key, and the pieces the item draws
 * after it before the next whole key (`canvasSubOrders`).
 */
export function isOwnKey({ own }: CanvasGroupWindow, key: number): boolean {
  return key >= own && key < own + 1;
}

/** Whether `key` is one of the keys the window collects. */
export function collects(window: CanvasGroupWindow, key: number): boolean {
  return key >= window.from && key < window.to && !isOwnKey(window, key);
}

/** A run of keys `[from, to)`. */
export interface KeySpan {
  readonly from: number;
  readonly to: number;
}

/** Whether `key` lies in `span`. */
export const isIn = (span: KeySpan, key: number) => key >= span.from && key < span.to;

/** One draw of the keys `[from, to)` that `admits` lets through. */
export interface DrawStep extends KeySpan {
  admits(key: number): boolean;
}

/** A clipping owner with no group, as `drawOrderOf` orders its keys. */
export interface InertOwner {
  readonly window: CanvasGroupWindow;
  /** The keys of its `show_behind_parent` children. */
  readonly behind: readonly KeySpan[];
  /** Whether child canvas items draw at its own key, as a TileMapLayer's quadrants do. */
  readonly holdsChildItems: boolean;
}

/** The draws of the keys of `[from, to)` that `accept` admits, in Godot's order around each inert owner. */
export function drawOrderOf(
  accept: (key: number) => boolean,
  from: number,
  to: number,
  inert: readonly InertOwner[]
): DrawStep[] {
  const owners = inert
    .filter((owner) => owner.window.from >= from && owner.window.from < to)
    .map((owner) => ({ window: owner.window, early: earlySpansOf(owner) }))
    .filter((owner) => owner.early.length > 0)
    .sort((a, b) => a.window.from - b.window.from || b.window.to - a.window.to);
  if (owners.length === 0) return [{ from, to, admits: accept }];
  const isEarly = (key: number) => owners.some((owner) => owner.early.some((span) => isIn(span, key)));
  const steps: DrawStep[] = [];
  const drawnEarly: KeySpan[] = [];
  const emitted = new Set<(typeof owners)[number]>();
  let cursor = from;
  const addRest = (start: number, end: number) => {
    if (start < end) steps.push({ from: start, to: end, admits: (key) => accept(key) && !isEarly(key) });
  };
  // Behind, self, then others (`renderer_canvas_cull.cpp:477-490`), recursing through an inert behind child.
  const addEarly = (owner: (typeof owners)[number]) => {
    emitted.add(owner);
    for (const span of owner.early) {
      for (const nested of owners) {
        if (!emitted.has(nested) && nested.window.from >= span.from && nested.window.to <= span.to)
          addEarly(nested);
      }
      // The spans drawn so far, by count: `drawnEarly` only grows, so no copy per step.
      const drawnCount = drawnEarly.length;
      steps.push({
        ...span,
        admits: (key) => accept(key) && !drawnEarly.some((done, i) => i < drawnCount && isIn(done, key)),
      });
      drawnEarly.push(span);
    }
  };
  for (const owner of owners) {
    addRest(cursor, owner.window.from);
    if (!emitted.has(owner)) addEarly(owner);
    cursor = owner.window.from;
  }
  addRest(cursor, to);
  return steps;
}

/** The spans an inert owner draws before its other children: its behind spans, then its own slot. */
function earlySpansOf({ window, behind, holdsChildItems }: InertOwner): readonly KeySpan[] {
  return holdsChildItems ? [...behind, { from: window.own, to: window.own + 1 }] : behind;
}

/**
 * The index of the window that holds `key`, its owner's slot included, or -1. `windows` do not
 * overlap and are sorted by `from`, so the search takes a few steps for any number of groups.
 */
export function windowIndexAt(windows: readonly { window: CanvasGroupWindow }[], key: number): number {
  let low = 0;
  let high = windows.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const { window } = windows[mid]!;
    if (key < window.from) high = mid - 1;
    else if (key >= window.to) low = mid + 1;
    else return mid;
  }
  return -1;
}

/** Orders groups by the start of their window, as `windowIndexAt` needs. */
export function sortedByWindow<T extends { window: CanvasGroupWindow }>(groups: readonly T[]): T[] {
  return [...groups].sort((a, b) => a.window.from - b.window.from);
}
