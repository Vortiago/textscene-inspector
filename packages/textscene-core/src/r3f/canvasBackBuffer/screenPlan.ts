import * as THREE from 'three';
import { transformBox } from '../../shaders/pipeline/transformBox';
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
 * Plans `screen`'s copies of a frame `camera` draws, from `windows`, its outermost groups, and `drawing`.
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
  view.setFromProjectionMatrix(
    viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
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
  if (key === null || !isInView(object)) return;
  const group = groupAt(key);
  if (group) listing.readGroups.add(group);
  // A group buffer's draw reads the canvas drawn before the group (`renderer_canvas_render_rd.cpp:426-441`).
  reader.read(group ? listing.screen.behindGroup.texture : listing.screen.backBuffer.target.texture);
  listing.items.push({ key, layer: layerOf(key), isGrouped: group !== null, reads: reader });
}

/** The camera's view `planScreen` culls readers by, and scratch for a reader's placed rect. */
const view = new THREE.Frustum();
const viewMatrix = new THREE.Matrix4();
const placedRect = new THREE.Box3();

/**
 * Godot culls an item whose rect misses the view (`renderer_canvas_cull.cpp:259`).
 * @perFrame
 */
function isInView(object: THREE.Object3D): boolean {
  const { children } = object;
  if (children.length === 0) return isRectInView(object);
  for (let i = 0; i < children.length; i++) if (isRectInView(children[i]!)) return true;
  return false;
}

/** @perFrame */
function isRectInView(object: THREE.Object3D): boolean {
  const rect = (object as THREE.Mesh).geometry?.boundingBox;
  if (!rect) return true;
  return view.intersectsBox(transformBox(placedRect.copy(rect), object.matrixWorld));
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
 * The draw-order key of `object`, or null if `camera` hides it (`renderer_canvas_cull.cpp:259`).
 * @perFrame
 */
function drawnKeyOf(object: THREE.Object3D, camera: THREE.Camera): number | null {
  if (!camera.layers.test(object.layers)) return null;
  let key: number | null = null;
  for (let at: THREE.Object3D | null = object; at; at = at.parent) {
    if (!at.visible) return null;
    if (at.userData[OVER_EVERY_LAYER]) return Number.POSITIVE_INFINITY;
    // A CanvasLayer's group has a NaN order and keys its items by their parent, as `canvasKeyOf` does.
    if (key === null && (at as THREE.Group).isGroup && !Number.isNaN(at.renderOrder)) key = at.renderOrder;
  }
  return key ?? 0;
}
