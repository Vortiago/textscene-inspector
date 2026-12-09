import type { StoredDepthRead } from '../../spatial/shadowAtlasDepth.js';
import { formatDirectionalShadowColour } from './shadowAtlas.js';

/** Written only by `setStoredDepthRead`: every canvas of a page shares one sun atlas and its read. */
let pageRead: StoredDepthRead | null = null;

/**
 * Sets the read every draw of the page's sun atlas makes of its stored depth, and the atlas colour it reads.
 * @perFrame
 */
export function setStoredDepthRead(read: StoredDepthRead): void {
  pageRead = read;
  formatDirectionalShadowColour(read);
}

/**
 * The page's read, or the hand filter, which reads the two bytes on any GPU, before an app sets one.
 * @perFrame
 */
export function storedDepthRead(): StoredDepthRead {
  return pageRead ?? 'fetched';
}

/** The read a surface takes: `requested`, or the page's. A float read of a byte atlas would misread it. */
export function storedDepthReadFor(requested: StoredDepthRead | undefined): StoredDepthRead {
  const page = storedDepthRead();
  if (requested === undefined) return page;
  if ((requested === 'float') !== (page === 'float'))
    throw new Error(
      `expected a stored depth read of the page's colour, ${page}, got ${requested}: call setStoredDepthRead first`
    );
  return requested;
}
