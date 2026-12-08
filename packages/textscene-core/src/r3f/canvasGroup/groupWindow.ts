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
 * @perFrame
 */
export function isOwnKey({ own }: CanvasGroupWindow, key: number): boolean {
  return key >= own && key < own + 1;
}

/**
 * Whether `key` is one of the keys the window collects.
 * @perFrame
 */
export function collects(window: CanvasGroupWindow, key: number): boolean {
  return key >= window.from && key < window.to && !isOwnKey(window, key);
}

/** A run of keys `[from, to)`. */
export interface KeySpan {
  readonly from: number;
  readonly to: number;
}

/**
 * Whether `key` lies in `span`.
 * @perFrame
 */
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

const NO_OWNERS: readonly InertOwner[] = [];
const NO_SPANS: readonly KeySpan[] = [];

/**
 * The keys of a span that `accepts` takes, less those an inert owner draws early, and less the first
 * `drawnCount` of `drawn`. A prototype method, not a closure for each step.
 */
class KeyStep implements DrawStep {
  readonly from: number;
  readonly to: number;

  constructor(
    span: KeySpan,
    private readonly accepts: (key: number) => boolean,
    private readonly early: readonly InertOwner[] = NO_OWNERS,
    private readonly drawn: readonly KeySpan[] = NO_SPANS,
    private readonly drawnCount = 0
  ) {
    this.from = span.from;
    this.to = span.to;
  }

  /** @perFrame */
  admits(key: number): boolean {
    if (!this.accepts(key)) return false;
    for (let i = 0; i < this.drawnCount; i++) if (isIn(this.drawn[i]!, key)) return false;
    return !isEarly(this.early, key);
  }
}

/** The own slot of `window` as a step: the keys of the owner's pixels. */
export class OwnKeyStep implements DrawStep {
  readonly from: number;
  readonly to: number;

  constructor(private readonly window: CanvasGroupWindow) {
    this.from = window.own;
    this.to = window.own + 1;
  }

  /** @perFrame */
  admits(key: number): boolean {
    return isOwnKey(this.window, key);
  }
}

/**
 * A part of `step`, over the keys `[from, to)` of it. Written by `narrow`, and read by the draw it is
 * handed to, before the next `narrow`.
 */
export class StepSlice implements DrawStep {
  from = 0;
  to = 0;
  private step: DrawStep | null = null;

  /** @perFrame */
  narrow(step: DrawStep, from: number, to: number): this {
    this.step = step;
    this.from = from;
    this.to = to;
    return this;
  }

  /** @perFrame */
  admits(key: number): boolean {
    return this.step!.admits(key);
  }
}

/**
 * Whether `key` lies in a span an inert owner draws early.
 * @perFrame
 */
function isEarly(owners: readonly InertOwner[], key: number): boolean {
  for (let i = 0; i < owners.length; i++) {
    const { window, behind, holdsChildItems } = owners[i]!;
    if (holdsChildItems && isOwnKey(window, key)) return true;
    for (let span = 0; span < behind.length; span++) if (isIn(behind[span]!, key)) return true;
  }
  return false;
}

/** What `drawOrderOf` writes while it orders: the steps, the spans drawn early so far and the owners emitted. */
interface DrawOrder {
  readonly accept: (key: number) => boolean;
  readonly owners: readonly InertOwner[];
  readonly steps: DrawStep[];
  readonly drawnEarly: KeySpan[];
  readonly isEmitted: boolean[];
}

/**
 * The draws of the keys of `[from, to)` that `accept` admits, in Godot's order around each inert owner.
 * @perFrame
 */
export function drawOrderOf(
  accept: (key: number) => boolean,
  from: number,
  to: number,
  inert: readonly InertOwner[]
): DrawStep[] {
  const owners = earlyOwnersIn(inert, from, to);
  if (owners.length === 0) return [new KeyStep({ from, to }, accept)];
  const order: DrawOrder = { accept, owners, steps: [], drawnEarly: [], isEmitted: [] };
  let cursor = from;
  for (let index = 0; index < owners.length; index++) {
    addRest(order, cursor, owners[index]!.window.from);
    if (!order.isEmitted[index]) addEarly(order, index);
    cursor = owners[index]!.window.from;
  }
  addRest(order, cursor, to);
  return order.steps;
}

/**
 * The inert owners that start in `[from, to)` and draw a span early, by window start and then the
 * wider window first.
 * @perFrame
 */
function earlyOwnersIn(inert: readonly InertOwner[], from: number, to: number): InertOwner[] {
  const owners: InertOwner[] = [];
  for (let i = 0; i < inert.length; i++) {
    const owner = inert[i]!;
    const isInSpan = owner.window.from >= from && owner.window.from < to;
    if (isInSpan && (owner.holdsChildItems || owner.behind.length > 0)) owners.push(owner);
  }
  return owners.sort(widerWindowFirst);
}

function widerWindowFirst(a: InertOwner, b: InertOwner): number {
  return a.window.from - b.window.from || b.window.to - a.window.to;
}

/** @perFrame */
function addRest({ accept, owners, steps }: DrawOrder, start: number, end: number): void {
  if (start < end) steps.push(new KeyStep({ from: start, to: end }, accept, owners));
}

/**
 * Behind, self, then others (`renderer_canvas_cull.cpp:477-490`), recursing through an inert behind child.
 * @perFrame
 */
function addEarly(order: DrawOrder, index: number): void {
  const { accept, owners, steps, drawnEarly, isEmitted } = order;
  isEmitted[index] = true;
  const spans = earlySpansOf(owners[index]!);
  for (let at = 0; at < spans.length; at++) {
    const span = spans[at]!;
    for (let nested = 0; nested < owners.length; nested++) {
      const { from, to } = owners[nested]!.window;
      if (!isEmitted[nested] && from >= span.from && to <= span.to) addEarly(order, nested);
    }
    // The spans drawn so far, by count: `drawnEarly` only grows, so no copy per step.
    steps.push(new KeyStep(span, accept, NO_OWNERS, drawnEarly, drawnEarly.length));
    drawnEarly.push(span);
  }
}

/**
 * The spans an inert owner draws before its other children: its behind spans, then its own slot.
 * @perFrame
 */
function earlySpansOf({ window, behind, holdsChildItems }: InertOwner): readonly KeySpan[] {
  if (!holdsChildItems) return behind;
  const spans: KeySpan[] = [];
  for (let i = 0; i < behind.length; i++) spans.push(behind[i]!);
  spans.push({ from: window.own, to: window.own + 1 });
  return spans;
}

/**
 * The index of the window that holds `key`, its owner's slot included, or -1. `windows` do not
 * overlap and are sorted by `from`, so the search takes a few steps for any number of groups.
 * @perFrame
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

/**
 * Orders groups by the start of their window, as `windowIndexAt` needs.
 * @perFrame
 */
export function byWindowStart<T extends { window: CanvasGroupWindow }>(a: T, b: T): number {
  return a.window.from - b.window.from;
}
