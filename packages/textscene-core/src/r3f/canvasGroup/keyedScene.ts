/**
 * The scene as the pass reads it: each object with its paint-order key and its world box, from one
 * walk a frame, and the boxes each group drew.
 */

import * as THREE from 'three';
import { canvasKeyOf, type KeyedObjects } from '../canvasKeyWindow';
import { isNodeIcon } from '../editorHelpers';
import { isDrawable } from '../../shaders/pipeline/drawable';
import { byWindowStart, collects, windowIndexAt, type CanvasGroupWindow } from './groupWindow';
import { worldBox } from './groupRegion';
import type { CanvasGroupEntry } from './groupEntries';
import { truncate } from '@textscene/utils/truncate';

const RECT_KEY = 'tscnCanvasGroupRect';

/**
 * The `userData` of a group's rect mesh. The pass measures no box for it: an enclosing group
 * merges the rect `fit` answers, which Godot grows by the clear margin (`:236`).
 */
export function canvasGroupRectTag(): { tscnCanvasGroupRect: true } {
  return { [RECT_KEY]: true };
}

const CHILD_ITEMS_KEY = 'tscnChildCanvasItems';

/** The `userData` over a node's child canvas items: they draw at its key, but are none of its own pixels. */
export function childCanvasItemsTag(): { tscnChildCanvasItems: true } {
  return { [CHILD_ITEMS_KEY]: true };
}

/**
 * Whether `object` is a group's rect mesh, tagged by `canvasGroupRectTag`.
 * @perFrame
 */
function isCanvasGroupRect(object: THREE.Object3D): boolean {
  return object.userData[RECT_KEY] === true;
}

/** The span of keys from the first window to the last, which holds every group's items. */
export interface WindowSpan {
  first: number;
  last: number;
}

/** @perFrame */
function widenSpan(this: WindowSpan, { window }: CanvasGroupEntry): void {
  this.first = Math.min(this.first, window.own, window.from);
  this.last = Math.max(this.last, window.to);
}

/**
 * Writes to `into` the span of keys from the first window of `entries` to the last.
 * @perFrame
 */
export function windowSpanOf(entries: ReadonlySet<CanvasGroupEntry>, into: WindowSpan): void {
  into.first = Infinity;
  into.last = -Infinity;
  entries.forEach(widenSpan, into);
}

/** Every object of a scene with its paint-order key, from one walk a frame. */
export interface KeyedScene extends KeyedObjects {
  objects: THREE.Object3D[];
  keys: number[];
  /**
   * The world box of each mesh `camera` draws that is visible and under no node icon or group rect,
   * so a group lists it. Null for any other object, and for one with a key outside the span of the windows.
   */
  boxes: (THREE.Box3 | null)[];
  /** Whether the object is under a node's child canvas items, tagged by `childCanvasItemsTag`. */
  isChildItem: boolean[];
  ends: number[];
  minKeys: number[];
  maxKeys: number[];
  /** The index of the first Group drawn at each key, which is the object of a canvas item. */
  groupAt: Map<number, number>;
}

/** An empty keyed scene, which `keyScene` fills each frame. */
export function newKeyedScene(): KeyedScene {
  return {
    objects: [],
    keys: [],
    boxes: [],
    isChildItem: [],
    ends: [],
    minKeys: [],
    maxKeys: [],
    groupAt: new Map(),
  };
}

/** What `visit` reads and writes during one walk. */
interface Walk {
  keyed: KeyedScene;
  camera: THREE.Camera;
  span: WindowSpan;
  count: number;
}

/** Written only by `keyScene`, which `visit` reads. */
const walk: Walk = {
  keyed: newKeyedScene(),
  camera: undefined as unknown as THREE.Camera,
  span: { first: 0, last: 0 },
  count: 0,
};

/**
 * The arrays are written past a cursor and cut once, so a frame keeps their backing stores.
 * @perFrame
 */
export function keyScene(
  keyed: KeyedScene,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  span: WindowSpan
): void {
  walk.keyed = keyed;
  walk.camera = camera;
  walk.span = span;
  walk.count = 0;
  keyed.groupAt.clear();
  visit(scene, 0, true, false);
  const { count } = walk;
  truncate(keyed.objects, count);
  truncate(keyed.keys, count);
  truncate(keyed.boxes, count);
  truncate(keyed.isChildItem, count);
  truncate(keyed.ends, count);
  truncate(keyed.minKeys, count);
  truncate(keyed.maxKeys, count);
}

/** @perFrame */
function visit(
  object: THREE.Object3D,
  inherited: number,
  isMeasuredBranch: boolean,
  isChildItemBranch: boolean
): void {
  const { keyed, camera, span } = walk;
  const key = canvasKeyOf(object, inherited);
  const isChildItem = isChildItemBranch || object.userData[CHILD_ITEMS_KEY] === true;
  const isMeasured = isMeasuredBranch && object.visible && !isNodeIcon(object) && !isCanvasGroupRect(object);
  const index = walk.count++;
  keyed.objects[index] = object;
  keyed.keys[index] = key;
  const isGrouped = key >= span.first && key < span.last;
  keyed.boxes[index] =
    isMeasured && isDrawable(object) && isGrouped && camera.layers.test(object.layers)
      ? worldBox(object)
      : null;
  keyed.isChildItem[index] = isChildItem;
  keyed.ends[index] = index + 1;
  keyed.minKeys[index] = key;
  keyed.maxKeys[index] = key;
  if (object instanceof THREE.Group && !keyed.groupAt.has(key)) keyed.groupAt.set(key, index);
  for (let child = 0; child < object.children.length; child++)
    visit(object.children[child]!, key, isMeasured, isChildItem);
  keyed.ends[index] = walk.count;
  for (let i = index + 1; i < keyed.ends[index]!; i = keyed.ends[i]!) {
    keyed.minKeys[index] = Math.min(keyed.minKeys[index]!, keyed.minKeys[i]!);
    keyed.maxKeys[index] = Math.max(keyed.maxKeys[index]!, keyed.maxKeys[i]!);
  }
}

interface GroupWindowBoxes {
  readonly window: CanvasGroupWindow;
  readonly items: THREE.Box3[];
}

/** Each row has disjoint windows in paint order. A key can belong to one group per row. */
export interface GroupBounds {
  readonly rows: readonly (readonly GroupWindowBoxes[])[];
  readonly drawn: ReadonlyMap<CanvasGroupEntry, THREE.Box3[]>;
}

/**
 * An enclosing group and its children use separate rows so both collect a child's boxes.
 * @notPerFrame built by `buildNesting` when the active groups change
 */
export function newGroupBounds(groups: readonly CanvasGroupEntry[]): GroupBounds {
  const drawn = new Map<CanvasGroupEntry, THREE.Box3[]>();
  const rows: GroupWindowBoxes[][] = [];
  for (const group of [...groups].sort(byWindowStart)) {
    const { window } = group;
    const items: THREE.Box3[] = [];
    drawn.set(group, items);
    // eslint-disable-next-line work/no-nested-scan -- rows are at most the canvas groups that overlap, built on a group change.
    let row = rows.find((entries) => entries[entries.length - 1]!.window.to <= window.from);
    if (!row) {
      row = [];
      rows.push(row);
    }
    row.push({ window, items });
  }
  return { rows, drawn };
}

/** @perFrame */
function fillSingleWindow({ window, items }: GroupWindowBoxes, { keys, boxes }: KeyedScene): void {
  let count = 0;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box && collects(window, keys[i]!)) items[count++] = box;
  }
  truncate(items, count);
}

/**
 * Refill each list in scene order, dropping both old items and the rects added by `fitGroups`.
 * @perFrame
 */
export function drawnBoxes({ rows }: GroupBounds, keyed: KeyedScene): void {
  const { keys, boxes } = keyed;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.length === 1) {
      fillSingleWindow(row[0]!, keyed);
      continue;
    }
    for (let j = 0; j < row.length; j++) truncate(row[j]!.items, 0);
    for (let j = 0; j < boxes.length; j++) {
      const box = boxes[j];
      if (!box) continue;
      const key = keys[j]!;
      const at = windowIndexAt(row, key);
      if (at < 0) continue;
      const { window, items } = row[at]!;
      if (collects(window, key)) items.push(box);
    }
  }
}

/**
 * The object whose subtree holds every drawable of `window`, or undefined for the whole scene.
 * @perFrame
 */
export function windowRootOf(
  { objects, keys, ends, minKeys, maxKeys, groupAt }: KeyedScene,
  window: CanvasGroupWindow
): number | undefined {
  const at = groupAt.get(window.own);
  if (at === undefined) return undefined;
  for (let i = 0; i < objects.length;) {
    if (i === at || maxKeys[i]! < window.from || minKeys[i]! >= window.to) {
      i = ends[i]!;
      continue;
    }
    if (isDrawable(objects[i]!) && keys[i]! < window.to && keys[i]! >= window.from) return undefined;
    i++;
  }
  return at;
}
