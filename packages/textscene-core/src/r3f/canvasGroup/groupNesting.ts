/**
 * How the mounted groups of one scene nest: which clipping owners draw nothing, which group
 * encloses which, and the order the groups fit in.
 */

import type { CanvasClip } from '../lighting2d/lightPassHost';
import { sameElements } from '../../utils/sameElements';
import { collects } from './groupWindow';
import type { CanvasGroupEntry, ClippingEntry } from './groupEntries';
import { newGroupBounds, type GroupBounds, type KeyedScene } from './keyedScene';
import { truncate } from '@textscene/utils/truncate';

/** The mounted groups of one scene, and how they nest. */
export interface SceneGroups {
  /** Written only by `registerCanvasGroup`. */
  readonly entries: Set<CanvasGroupEntry>;
  /**
   * Written by `nestingOf` on the first frame after a change, or after the set of clipping groups
   * whose owner draws nothing changes. `registerCanvasGroup` clears it.
   */
  nesting: GroupNesting | null;
  /** Written only by `clipGroupsDrawingNothing`, which rewrites it each frame. */
  readonly inertClips: InertClips;
}

/** The mounted groups of a scene that has none yet. */
export function newSceneGroups(): SceneGroups {
  return { entries: new Set(), nesting: null, inertClips: { inert: [], holdingChildItems: new Set() } };
}

/** How the mounted groups of one scene nest. Stable while no group mounts or unmounts. */
export interface GroupNesting {
  /** Lookup by paint key and by group, with one list of drawn boxes per active group. */
  bounds: GroupBounds;
  /** The groups left out of the nesting: clipping groups whose owner draws nothing. */
  inert: readonly ClippingEntry[];
  /** Every group, the innermost first, so an enclosing group merges the rect of each group inside it. */
  innermostFirst: CanvasGroupEntry[];
  /** The groups whose window collects each group's own key. */
  enclosing: ReadonlyMap<CanvasGroupEntry, readonly CanvasGroupEntry[]>;
  /** The groups inside no other group's window, whose items the frame leaves out. */
  outermost: CanvasGroupEntry[];
}

/** The clipping groups whose owner draws no pixel, and those of them with child canvas items at its key. */
export interface InertClips {
  inert: ClippingEntry[];
  holdingChildItems: Set<ClippingEntry>;
}

/** Written only by `clipGroupsDrawingNothing`, and read by no one after it returns. */
const clipping: ClippingEntry[] = [];
const byOwn: ClippingEntry[] = [];
const drawsPixels = new Set<ClippingEntry>();
let clippingCount = 0;

/** @perFrame */
function addClipping(group: CanvasGroupEntry): void {
  if (group.kind === 'clip') clipping[clippingCount++] = group;
}

function byOwnSlot(a: ClippingEntry, b: ClippingEntry): number {
  return a.window.own - b.window.own;
}

/**
 * The clipping groups whose owner has no commands, drawn or undrawn (`renderer_canvas_cull.cpp:462`).
 * @perFrame
 */
export function clipGroupsDrawingNothing(
  groups: SceneGroups,
  { keys, boxes, isChildItem }: KeyedScene
): InertClips {
  const result = groups.inertClips;
  clippingCount = 0;
  groups.entries.forEach(addClipping);
  truncate(clipping, clippingCount);
  result.holdingChildItems.clear();
  drawsPixels.clear();
  // The own slots `[own, own + 1)` do not overlap, so a search finds the owner of a key.
  for (let i = 0; i < clippingCount; i++) byOwn[i] = clipping[i]!;
  truncate(byOwn, clippingCount);
  byOwn.sort(byOwnSlot);
  for (let i = 0; i < boxes.length && drawsPixels.size < byOwn.length; i++) {
    if (!boxes[i]) continue;
    const owner = ownerOfKey(byOwn, keys[i]!);
    if (owner) (isChildItem[i] ? result.holdingChildItems : drawsPixels).add(owner);
  }
  let inertCount = 0;
  for (let i = 0; i < clippingCount; i++) {
    const group = clipping[i]!;
    if (!drawsPixels.has(group) && !group.hasUndrawnCommands) result.inert[inertCount++] = group;
  }
  truncate(result.inert, inertCount);
  return result;
}

/** The group whose own slot holds `key`, among `byOwn`, which are sorted by `window.own`. */
function ownerOfKey(byOwn: readonly ClippingEntry[], key: number): ClippingEntry | undefined {
  let low = 0;
  let high = byOwn.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const { window } = byOwn[mid]!;
    if (key < window.own) high = mid - 1;
    else if (key >= window.own + 1) low = mid + 1;
    else return byOwn[mid];
  }
  return undefined;
}

/**
 * `nestingOf` over the groups that are not in `inert`, which only a clipping owner with no pixel is.
 * @perFrame
 */
export function nestingOf(groups: SceneGroups, inert: readonly ClippingEntry[]): GroupNesting {
  const cached = groups.nesting;
  if (cached && sameElements(cached.inert, inert)) return cached;
  groups.nesting = buildNesting(groups.entries, inert);
  return groups.nesting;
}

/**
 * The groups whose window collects each group's own key, in the order of `nested`, swept by own key.
 * @notPerFrame built with the nesting
 */
function enclosingGroups(
  nested: readonly CanvasGroupEntry[]
): Map<CanvasGroupEntry, readonly CanvasGroupEntry[]> {
  const position = new Map(nested.map((group, index) => [group, index]));
  const byStart = [...nested].sort((a, b) => a.window.from - b.window.from);
  const byOwn = [...nested].sort((a, b) => a.window.own - b.window.own);
  const open: CanvasGroupEntry[] = [];
  const found = new Map<CanvasGroupEntry, readonly CanvasGroupEntry[]>();
  let started = 0;
  for (const inner of byOwn) {
    const key = inner.window.own;
    while (started < byStart.length && byStart[started]!.window.from <= key) open.push(byStart[started++]!);
    dropClosedWindows(open, key);
    const around = collectingOwnKey(open, inner);
    around.sort((a, b) => position.get(a)! - position.get(b)!);
    found.set(inner, around);
  }
  return new Map(nested.map((group) => [group, found.get(group)!]));
}

/** Removes the windows that end at or before `key`, which no later key reaches. */
function dropClosedWindows(open: CanvasGroupEntry[], key: number): void {
  let kept = 0;
  for (let i = 0; i < open.length; i++) {
    if (open[i]!.window.to > key) open[kept++] = open[i]!;
  }
  truncate(open, kept);
}

function collectingOwnKey(open: readonly CanvasGroupEntry[], inner: CanvasGroupEntry): CanvasGroupEntry[] {
  const around: CanvasGroupEntry[] = [];
  for (let i = 0; i < open.length; i++) {
    const group = open[i]!;
    if (group !== inner && collects(group.window, inner.window.own)) around.push(group);
  }
  return around;
}

/**
 * The nesting of `entries` less `inert`, which the caller rewrites each frame, so it is copied.
 * @notPerFrame a group mounting or unmounting, or a change of the inert set, builds it
 */
function buildNesting(entries: ReadonlySet<CanvasGroupEntry>, inert: readonly ClippingEntry[]): GroupNesting {
  const inertGroups = new Set(inert);
  const nested = [...entries].filter(
    (group) => group.kind === 'composite' || !inertGroups.has(group as ClippingEntry)
  );
  const enclosing = enclosingGroups(nested);
  const around = (group: CanvasGroupEntry) => enclosing.get(group)!;
  return {
    bounds: newGroupBounds(nested),
    inert: inert.slice(),
    innermostFirst: nested.sort((a, b) => around(b).length - around(a).length),
    enclosing,
    outermost: nested.filter((group) => around(group).length === 0),
  };
}

/**
 * Fits every group, the innermost first, and writes the groups whose `fit` answered a rect to `drawing`.
 * @perFrame
 */
export function fitGroups(
  drawing: Set<CanvasGroupEntry>,
  { innermostFirst, enclosing, bounds: { drawn } }: GroupNesting,
  frameClip: CanvasClip | null
): void {
  drawing.clear();
  for (let i = 0; i < innermostFirst.length; i++) {
    const group = innermostFirst[i]!;
    const around = enclosing.get(group)!;
    const items = drawn.get(group)!;
    const rect =
      group.kind === 'composite' && around.length > 0
        ? group.fitNested(items, frameClip)
        : group.fit(items, frameClip);
    if (!rect) continue;
    drawing.add(group);
    for (let outer = 0; outer < around.length; outer++) drawn.get(around[outer]!)!.push(rect);
  }
}
