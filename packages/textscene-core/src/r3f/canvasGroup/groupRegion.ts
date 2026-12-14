/**
 * The texels a clipping group reads: the box of its owner and of the items in its window, in frame
 * pixels. The group's buffer copies and draws only there, as Godot clears only the group's rect
 * grown by a margin (`renderer_canvas_render_rd.cpp:812-866`).
 */

import * as THREE from 'three';
import { transformBox } from '../../shaders/pipeline/transformBox';
import { drawableLocalBox, type Drawable } from '../../shaders/pipeline/drawable';
import { perObject } from '@textscene/utils/perObject';
import { CANVAS_ITEM_GROUP_MODE_DEFAULT_CLEAR_MARGIN } from '../../godot/rendering/rendering.js';
import type { CanvasFrameTarget } from './groupEntries';
import type { KeyedScene } from './keyedScene';
import { windowIndexAt, type CanvasGroupWindow } from './groupWindow';

/** A rectangle of frame texels in GL texel space: the corner at the bottom left, then the size. */
export interface TexelRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Godot's clear margin plus the texel a filter or a derivative at the region's edge reads beyond it. */
const REGION_PAD = CANVAS_ITEM_GROUP_MODE_DEFAULT_CLEAR_MARGIN + 1;

/** Each drawable's world box, reused every frame. Written only by `worldBox`. */
const worldBoxOf = perObject((_object: Drawable) => new THREE.Box3());

/**
 * The bounds of a drawable object's geometry, its instances included, in world space.
 * @perFrame
 */
export function worldBox(object: Drawable): THREE.Box3 | null {
  const local = drawableLocalBox(object);
  return local.isEmpty() ? null : transformBox(worldBoxOf(object).copy(local), object.matrixWorld);
}

const corner = new THREE.Vector3();
const view = new THREE.Matrix4();

/** The pixel bounds of each group, kept between frames. Written only by `clipRegions`. */
const bounds: PixelBounds[] = [];

function boundsAt(at: number): PixelBounds {
  return (bounds[at] ??= { minX: 0, minY: 0, maxX: 0, maxY: 0 });
}

function resetBounds(into: PixelBounds): void {
  into.minX = Infinity;
  into.minY = Infinity;
  into.maxX = -Infinity;
  into.maxY = -Infinity;
}

/**
 * The texel region of each group in `groups`, which are sorted by window and do not overlap: the
 * pixels of the boxes in its window, its owner's included because the mask reads the buffer there,
 * and of the rects of the groups nested in it, which `drawn` holds. A group whose items fall outside
 * the frame answers an empty region.
 * @perFrame
 */
export function clipRegions<G extends { window: CanvasGroupWindow }>(
  { keys, boxes }: KeyedScene,
  drawn: ReadonlyMap<G, readonly THREE.Box3[]>,
  camera: THREE.Camera,
  frame: CanvasFrameTarget,
  groups: readonly G[]
): TexelRegion[] {
  for (let at = 0; at < groups.length; at++) resetBounds(boundsAt(at));
  view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (!box) continue;
    const at = windowIndexAt(groups, keys[i]!);
    if (at >= 0) grow(bounds[at]!, box, frame);
  }
  const regions: TexelRegion[] = [];
  for (let at = 0; at < groups.length; at++) {
    const nested = drawn.get(groups[at]!);
    if (nested) for (let i = 0; i < nested.length; i++) grow(bounds[at]!, nested[i]!, frame);
    regions.push(regionOf(bounds[at]!, frame));
  }
  return regions;
}

interface PixelBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** @perFrame */
function grow(into: PixelBounds, box: THREE.Box3, frame: CanvasFrameTarget) {
  // An orthographic view: z moves neither pixel axis, so the four corners of the xy face bound the box.
  for (let i = 0; i < 4; i++) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, box.min.z).applyMatrix4(view);
    const px = (corner.x + 1) * 0.5 * frame.width;
    const py = (corner.y + 1) * 0.5 * frame.height;
    into.minX = Math.min(into.minX, px);
    into.maxX = Math.max(into.maxX, px);
    into.minY = Math.min(into.minY, py);
    into.maxY = Math.max(into.maxY, py);
  }
}

/** @perFrame */
function regionOf(b: PixelBounds, { width, height }: CanvasFrameTarget): TexelRegion {
  if (b.minX > b.maxX) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.max(0, Math.floor(b.minX) - REGION_PAD);
  const bottom = Math.max(0, Math.floor(b.minY) - REGION_PAD);
  const right = Math.min(width, Math.ceil(b.maxX) + REGION_PAD);
  const top = Math.min(height, Math.ceil(b.maxY) + REGION_PAD);
  return { x: left, y: bottom, width: Math.max(0, right - left), height: Math.max(0, top - bottom) };
}
