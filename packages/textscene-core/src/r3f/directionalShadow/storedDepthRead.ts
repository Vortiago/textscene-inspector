import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import type { StoredDepthRead } from '../../shaders/spatial/shadowAtlasDepth.js';
import { setStoredDepthRead } from '../../shaders/shadows/directional/pageStoredDepthRead.js';
import { filtersTwoBytesExactly } from './twoByteFilterProbe.js';
import { pageSearch } from '../../utils/pageEnvironment.js';

/** `?storedDepthRead=sampled`, `float` or `fetched` forces the page's read of the stored depth on any GPU. */
const FORCED_READS: readonly StoredDepthRead[] = ['sampled', 'float', 'fetched'];

const isForcedRead = (name: string): name is StoredDepthRead =>
  (FORCED_READS as readonly string[]).includes(name);

function forcedReadOf(search: string): StoredDepthRead | null {
  const named = new URLSearchParams(search).get('storedDepthRead');
  if (named === null) return null;
  if (isForcedRead(named)) return named;
  logger.warn(`[Shadow] expected storedDepthRead=${FORCED_READS.join('|')}, got ${named}: the probe picks`);
  return null;
}

/** Read once, at the first probe. */
let forcedRead: StoredDepthRead | null | undefined;

/** A float colour needs both: a linear filter of R32F and a draw into it. */
function filtersFloatColour(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  return (
    gl.getExtension('OES_texture_float_linear') !== null && gl.getExtension('EXT_color_buffer_float') !== null
  );
}

/** The read the probe picks: one sample wherever it matches the stored depth, the hand filter elsewhere. */
function probedRead(renderer: THREE.WebGLRenderer): StoredDepthRead {
  if (filtersTwoBytesExactly(renderer)) return 'sampled';
  return filtersFloatColour(renderer) ? 'float' : 'fetched';
}

/** Written only by `decideStoredDepthRead`: the first canvas's renderer decides for the page. */
let pageRead: StoredDepthRead | null = null;

/** The forced read, or the probe's where the GPU cannot draw a forced float colour. */
function readOf(renderer: THREE.WebGLRenderer): StoredDepthRead {
  forcedRead ??= forcedReadOf(pageSearch());
  if (forcedRead === null) return probedRead(renderer);
  if (forcedRead !== 'float' || filtersFloatColour(renderer)) return forcedRead;
  const probed = probedRead(renderer);
  logger.warn(
    `[Shadow] storedDepthRead=float needs a filtered float colour this GPU lacks, so the page reads ${probed}`
  );
  return probed;
}

/**
 * Picks the page's read on the first canvas's renderer, before any shadow or lit program draws.
 * @perFrame
 */
export function decideStoredDepthRead(renderer: THREE.WebGLRenderer): StoredDepthRead {
  if (pageRead === null) {
    pageRead = readOf(renderer);
    setStoredDepthRead(pageRead);
  }
  return pageRead;
}
