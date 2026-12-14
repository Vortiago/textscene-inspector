import { RGBA_BYTES } from './mipChain';

/** A 2 MiB upload fits the frame budget on headless Chromium (ADR-0042). */
export const BAND_BYTES = 2 * 1024 * 1024;

/** @canonical Rows per band for a texture `width` pixels wide, at least one. */
export function bandRows(width: number): number {
  return Math.max(1, Math.floor(BAND_BYTES / (width * RGBA_BYTES)));
}
