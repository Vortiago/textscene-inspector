import { useEffect } from 'react';
import { useStageElement } from './useStageElement.js';
import type { ViewportPointerHandlers } from './useViewportSelection.js';

/** Binds the canvas half of the click picking to the view's canvas element, or nothing when null. */
export function useCanvasPickListeners(handlers: ViewportPointerHandlers | null): void {
  const canvas = useStageElement();
  useEffect(() => (handlers ? bindCanvasPickListeners(canvas, handlers) : undefined), [canvas, handlers]);
}

/** Adds the listeners to `canvas` and to its window. The caller owns the returned remover. */
function bindCanvasPickListeners(canvas: HTMLElement, handlers: ViewportPointerHandlers): () => void {
  const { onCanvasPointerDown, onWindowPointerEnd, onWindowPointerMove } = handlers;
  const view = canvas.ownerDocument.defaultView;
  canvas.addEventListener('pointerdown', onCanvasPointerDown);
  view?.addEventListener('pointerup', onWindowPointerEnd);
  view?.addEventListener('pointercancel', onWindowPointerEnd);
  view?.addEventListener('pointermove', onWindowPointerMove);
  return () => {
    canvas.removeEventListener('pointerdown', onCanvasPointerDown);
    view?.removeEventListener('pointerup', onWindowPointerEnd);
    view?.removeEventListener('pointercancel', onWindowPointerEnd);
    view?.removeEventListener('pointermove', onWindowPointerMove);
  };
}
