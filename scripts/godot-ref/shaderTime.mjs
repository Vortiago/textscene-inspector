export const TIMED_CAPTURE_FPS = 1024;

export function canStepShaderTime(seconds) {
  return Number.isFinite(seconds) && seconds >= 0 && Number.isFinite(seconds * TIMED_CAPTURE_FPS);
}
