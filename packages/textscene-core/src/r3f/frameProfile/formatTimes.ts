/** A GPU time whose result has not arrived yet. */
export const PENDING = '–';

export function formatMs(ms: number): string {
  return ms.toFixed(2);
}

export function formatGpuMs(ms: number | null): string {
  return ms === null ? PENDING : formatMs(ms);
}

/** A per-frame count, with one decimal only where the frames differ. */
export function formatCount(perFrame: number): string {
  return String(Number(perFrame.toFixed(1)));
}
