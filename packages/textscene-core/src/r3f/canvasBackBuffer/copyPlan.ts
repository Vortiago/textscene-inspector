/**
 * Where a canvas copies its target into the back buffer, and where it blurs the back buffer's
 * levels: Godot's item loop (`renderer_canvas_render_rd.cpp:742-891`) over the items that read or copy.
 */

import { truncate } from '@textscene/utils/truncate';
import type { CanvasGroupEntry } from '../canvasGroup/groupEntries';

/** A rect in target pixels. A zero rect is the whole target (`texture_storage.cpp:4356`). */
export interface TargetRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** An item that reads the screen texture or copies the back buffer, in draw order. */
export interface CopyPlanItem {
  readonly key: number;
  /** The item's canvas: the copy state starts again in each (`:742-747`). */
  readonly layer: number;
  /** Whether the item draws inside a canvas group, where nothing copies (`:762`, `:777`). */
  readonly isGrouped: boolean;
  /** `uses_screen_texture`, with `uses_screen_texture_mipmaps` (`shader_compiler.cpp:926-933`). */
  readonly reads?: { readonly asksLevels: boolean };
  /** A BackBufferCopy's rect (`:762-769`). */
  readonly copies?: TargetRect;
  /** A group whose buffer is drawn here: Godot draws it in the back buffer, which a later reader then reads (`:812-866`). */
  readonly endsGroup?: CanvasGroupEntry;
}

/** A copy before the item at `key`, or the levels of the last copy built before it. */
export type CopyStep =
  | { readonly kind: 'copy'; readonly key: number; readonly rect: TargetRect; readonly withLevels: boolean }
  | { readonly kind: 'levels'; readonly key: number; readonly rect: TargetRect }
  | { readonly kind: 'group'; readonly key: number; readonly group: CanvasGroupEntry };

const WHOLE_TARGET: TargetRect = { x: 0, y: 0, width: 0, height: 0 };

/** The state of one canvas, under Godot's names. */
interface CanvasCopyState {
  layer: number;
  materialScreenTextureCached: boolean;
  materialScreenTextureMipmapsCached: boolean;
  backBufferRect: TargetRect;
  /** The group ends of this canvas since its last reader, which a later reader finds in the back buffer. */
  groupEnds: CopyPlanItem[];
}

/**
 * The copy steps of `items`, which are in draw order.
 * @perFrame
 */
export function canvasCopyPlan(items: readonly CopyPlanItem[]): CopyStep[] {
  const steps: CopyStep[] = [];
  const state: CanvasCopyState = {
    layer: NaN,
    materialScreenTextureCached: false,
    materialScreenTextureMipmapsCached: false,
    backBufferRect: WHOLE_TARGET,
    groupEnds: [],
  };
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    if (item.layer !== state.layer) startCanvas(state, item.layer);
    if (item.isGrouped) continue;
    if (item.endsGroup) state.groupEnds.push(item);
    else planItem(state, item, steps);
  }
  return steps;
}

/** @perFrame */
function startCanvas(state: CanvasCopyState, layer: number): void {
  state.layer = layer;
  state.materialScreenTextureCached = false;
  state.materialScreenTextureMipmapsCached = false;
  state.backBufferRect = WHOLE_TARGET;
  truncate(state.groupEnds, 0);
}

/** @perFrame */
function planItem(state: CanvasCopyState, { key, reads, copies }: CopyPlanItem, steps: CopyStep[]): void {
  for (let i = 0; i < state.groupEnds.length; i++) {
    const end = state.groupEnds[i]!;
    steps.push({ kind: 'group', key: end.key, group: end.endsGroup! });
  }
  truncate(state.groupEnds, 0);
  let backBufferCopy = false;
  let genMipmaps = false;
  if (copies) {
    backBufferCopy = true;
    state.backBufferRect = copies;
  }
  if (reads) {
    if (!state.materialScreenTextureCached) {
      backBufferCopy = true;
      state.backBufferRect = WHOLE_TARGET;
      genMipmaps = reads.asksLevels;
    } else if (!state.materialScreenTextureMipmapsCached) genMipmaps = reads.asksLevels;
  }
  if (backBufferCopy) {
    steps.push({ kind: 'copy', key, rect: state.backBufferRect, withLevels: genMipmaps });
    state.materialScreenTextureCached = true;
    state.materialScreenTextureMipmapsCached = genMipmaps;
    return;
  }
  if (genMipmaps) {
    steps.push({ kind: 'levels', key, rect: state.backBufferRect });
    state.materialScreenTextureMipmapsCached = true;
  }
}
