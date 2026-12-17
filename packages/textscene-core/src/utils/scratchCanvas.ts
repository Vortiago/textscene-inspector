/** A canvas no page shows, which the page's thread and a render worker both make. */
export type ScratchCanvas = OffscreenCanvas | HTMLCanvasElement;

/**
 * The page's own canvas element, or an `OffscreenCanvas` in a render worker, which has no document.
 *
 * @canonical A canvas no page shows, on the page or in a render worker
 */
export function scratchCanvas(width: number, height: number): ScratchCanvas | null {
  const element = globalThis.document?.createElement('canvas');
  if (!element) return typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(width, height);
  element.width = width;
  element.height = height;
  return element;
}
