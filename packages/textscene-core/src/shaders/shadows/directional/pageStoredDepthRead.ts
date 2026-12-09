import type { StoredDepthRead } from '../../spatial/shadowAtlasDepth.js';

/** Written only by `setStoredDepthRead`: every canvas of a page shares one sun atlas and its read. */
let pageRead: StoredDepthRead | null = null;

/**
 * Sets the read every draw of the page's sun atlas makes of its stored depth.
 * @perFrame
 */
export function setStoredDepthRead(read: StoredDepthRead): void {
  pageRead = read;
}

/**
 * The page's read, or the hand filter, which reads the two bytes on any GPU, before an app sets one.
 * @perFrame
 */
export function storedDepthRead(): StoredDepthRead {
  return pageRead ?? 'fetched';
}
