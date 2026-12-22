import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { isDrawingPreview } from '../cameraPreview.js';
import { useStageElement } from './useStageElement.js';
import type { ViewportPointerHandlers } from './useViewportSelection.js';

/** Binds the canvas half of the click picking to the view's canvas element, or nothing when null. */
export function useCanvasPickListeners(handlers: ViewportPointerHandlers | null): void {
  const canvas = useStageElement();
  const get = useThree((state) => state.get);
  useEffect(() => {
    if (!handlers) return undefined;
    return bindCanvasPickListeners(canvas, handlers, () => isDrawingPreview(get()));
  }, [canvas, handlers, get]);
}

/** Adds the listeners to `canvas` and to its window. The caller owns the returned remover. */
function bindCanvasPickListeners(
  canvas: HTMLElement,
  handlers: ViewportPointerHandlers,
  isPreviewing: () => boolean
): () => void {
  /** A preview drops every input (node_3d_editor_plugin.cpp:1826-1829). */
  const unlessPreviewing = (handle: (e: PointerEvent) => void) => (e: PointerEvent) => {
    if (!isPreviewing()) handle(e);
  };
  const onPointerDown = unlessPreviewing(handlers.onCanvasPointerDown);
  const onPointerEnd = unlessPreviewing(handlers.onWindowPointerEnd);
  const onPointerMove = unlessPreviewing(handlers.onWindowPointerMove);
  const view = canvas.ownerDocument.defaultView;
  canvas.addEventListener('pointerdown', onPointerDown);
  view?.addEventListener('pointerup', onPointerEnd);
  view?.addEventListener('pointercancel', onPointerEnd);
  view?.addEventListener('pointermove', onPointerMove);
  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    view?.removeEventListener('pointerup', onPointerEnd);
    view?.removeEventListener('pointercancel', onPointerEnd);
    view?.removeEventListener('pointermove', onPointerMove);
  };
}
