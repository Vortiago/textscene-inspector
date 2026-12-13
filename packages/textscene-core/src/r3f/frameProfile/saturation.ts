const MAX_FRAMES_PER_DISPLAY_FRAME = 64;

/** Run the requested load for a second before taking readings. */
export const SATURATED_WARMUP_MS = 1000;

/** @canonical Count requested by the profiler and the preview timing commands. */
export function checkSaturation(value: boolean | number, option = 'saturate'): void {
  if (
    typeof value !== 'boolean' &&
    (!Number.isInteger(value) || value < 2 || value > MAX_FRAMES_PER_DISPLAY_FRAME)
  ) {
    throw new Error(
      `expected ${option} to be true, false or a whole count from 2 to ${MAX_FRAMES_PER_DISPLAY_FRAME}, got ${String(value)}`
    );
  }
}

/** Aim for twice the display interval, even when the last window contained extra frames. */
export function framesForGpuTime(displayMs: number, gpuMs: number | null | undefined): number | null {
  if (gpuMs == null) return null;
  if (gpuMs === 0) return MAX_FRAMES_PER_DISPLAY_FRAME;
  return Math.min(MAX_FRAMES_PER_DISPLAY_FRAME, Math.max(2, Math.ceil((2 * displayMs) / gpuMs)));
}
