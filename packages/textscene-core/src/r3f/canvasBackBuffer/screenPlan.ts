/**
 * A frame's screen plan for one canvas: where its draws copy the back buffer, and which groups a
 * reader draws in, from the readers and BackBufferCopies listed in its `CanvasScreen`.
 */

import type * as THREE from 'three';
import { OVER_EVERY_LAYER } from '../canvasKeyWindow';
import { canvasKeyBound } from '../canvasPaintOrder';
import { collects, windowIndexAt } from '../canvasGroup/groupWindow';
import type { CanvasGroupEntry } from '../canvasGroup/groupEntries';
import { truncate } from '@textscene/utils/truncate';
import { canvasCopyPlan, type CopyPlanItem, type CopyStep, type TargetRect } from './copyPlan';
import type { CanvasScreen, ScreenReader } from './canvasScreen';

/** What a frame plans: the copy steps, and the groups that fill the canvas behind them first. */
export interface ScreenPlan {
  steps: CopyStep[];
  readGroups: Set<CanvasGroupEntry>;
}

export const newScreenPlan = (): ScreenPlan => ({ steps: [], readGroups: new Set() });

/** A canvas's keys run in layers of this many, so a key's quotient is its layer (`canvasRenderOrder`). */
const LAYER_KEYS = canvasKeyBound(1);

/** What `listReader` and `listCopy` read and write during one plan. */
interface Listing {
  screen: CanvasScreen;
  camera: THREE.Camera;
  items: CopyPlanItem[];
  windows: readonly CanvasGroupEntry[];
  drawing: ReadonlySet<CanvasGroupEntry>;
  readGroups: Set<CanvasGroupEntry>;
}

/** Written only by `planScreen`, which `listReader` and `listCopy` read. */
const listing: Listing = {
  screen: undefined as unknown as CanvasScreen,
  camera: undefined as unknown as THREE.Camera,
  items: [],
  windows: [],
  drawing: new Set(),
  readGroups: new Set(),
};

/**
 * Plans `screen`'s copies of a frame `camera` draws, with `windows` its outermost groups by start
 * and `drawing` the groups that draw.
 * @perFrame
 */
export function planScreen(
  screen: CanvasScreen,
  camera: THREE.Camera,
  windows: readonly CanvasGroupEntry[],
  drawing: ReadonlySet<CanvasGroupEntry>,
  into: ScreenPlan
): void {
  into.readGroups.clear();
  listing.screen = screen;
  listing.camera = camera;
  listing.windows = windows;
  listing.drawing = drawing;
  listing.readGroups = into.readGroups;
  truncate(listing.items, 0);
  screen.readers.forEach(listReader);
  screen.copies.forEach(listCopy);
  if (listing.items.length === 0) {
    truncate(into.steps, 0);
    return;
  }
  for (let i = 0; i < windows.length; i++) listGroupEnd(windows[i]!);
  listing.items.sort(byKey);
  into.steps = canvasCopyPlan(listing.items);
}

/** @perFrame */
function byKey(a: CopyPlanItem, b: CopyPlanItem): number {
  return a.key - b.key;
}

/** @perFrame */
function listReader(reader: ScreenReader, object: THREE.Object3D): void {
  const key = drawnKeyOf(object, listing.camera);
  if (key === null) return;
  const group = groupAt(key);
  if (group) listing.readGroups.add(group);
  // A draw into a group buffer reads the canvas as drawn before the group (`renderer_canvas_render_rd.cpp:426-441`).
  reader.read(group ? listing.screen.behindGroup.texture : listing.screen.backBuffer.target.texture);
  listing.items.push({ key, layer: layerOf(key), isGrouped: group !== null, reads: reader });
}

/** @perFrame */
function listCopy(rect: TargetRect, object: THREE.Object3D): void {
  const key = drawnKeyOf(object, listing.camera);
  if (key === null) return;
  listing.items.push({ key, layer: layerOf(key), isGrouped: groupAt(key) !== null, copies: rect });
}

/**
 * A group that draws ends at its owner's key, where Godot's back buffer holds its buffer.
 * @perFrame
 */
function listGroupEnd(group: CanvasGroupEntry): void {
  if (!listing.drawing.has(group)) return;
  const key = group.window.own;
  listing.items.push({ key, layer: layerOf(key), isGrouped: false, endsGroup: group });
}

/** @perFrame */
function layerOf(key: number): number {
  return Math.floor(key / LAYER_KEYS);
}

/**
 * The outermost group whose window collects `key`, or null for a key the canvas draws itself.
 * @perFrame
 */
function groupAt(key: number): CanvasGroupEntry | null {
  const at = windowIndexAt(listing.windows, key);
  if (at < 0) return null;
  const group = listing.windows[at]!;
  return collects(group.window, key) ? group : null;
}

/**
 * The draw-order key of `object` as `canvasKeyOf` gives it, or null while `camera` draws it not:
 * Godot culls a hidden item (`renderer_canvas_cull.cpp:259`).
 * @perFrame
 */
function drawnKeyOf(object: THREE.Object3D, camera: THREE.Camera): number | null {
  if (!camera.layers.test(object.layers)) return null;
  let key: number | null = null;
  for (let at: THREE.Object3D | null = object; at; at = at.parent) {
    if (!at.visible) return null;
    if (at.userData[OVER_EVERY_LAYER]) return Number.POSITIVE_INFINITY;
    if (key === null && (at as THREE.Group).isGroup) key = at.renderOrder;
  }
  return key ?? 0;
}
