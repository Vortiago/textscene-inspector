/** The modulate alpha under which an item culls with its subtree (`renderer_canvas_cull.cpp:328`). */
export const CANVAS_ITEM_CULL_ALPHA = 0.007;

// canvas_item.h:99 and viewport.h:334.
export const DEFAULT_VISIBILITY_LAYER = 1;

/** The layers of an item that sets none on the server, as opposed to a `CanvasItem` node. */
// renderer_canvas_cull.h:60
export const SERVER_ITEM_VISIBILITY_LAYER = 0xffffffff;
export const DEFAULT_CANVAS_CULL_MASK = 0xffffffff;

const DEFAULT_LAYERS: readonly number[] = [DEFAULT_VISIBILITY_LAYER];

// Most chains use just layer 1. Share the list whenever an ancestor already requires this mask.
export function requireCanvasLayer(above: readonly number[], layer: number): readonly number[] {
  if (above.length === 0 && layer === DEFAULT_VISIBILITY_LAYER) return DEFAULT_LAYERS;
  return above.includes(layer) ? above : [...above, layer];
}

// Each ancestor may match a different bit, even under y-sort (renderer_canvas_cull.cpp:115,310).
export function canvasLayersVisible(mask: number, layer: number, above: readonly number[]): boolean {
  if (!(mask & layer)) return false;
  for (let i = 0; i < above.length; i++) if (!(mask & above[i]!)) return false;
  return true;
}
