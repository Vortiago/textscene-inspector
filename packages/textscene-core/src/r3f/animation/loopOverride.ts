import type { LoopOverride } from '../contexts/AnimationTransportContext.js';

/**
 * Whether a clip repeats under the override, for a driver with no loop mode, such as AnimatedSprite2D.
 * @perFrame
 */
export function loopsUnderOverride(override: LoopOverride, authoredLoop: boolean): boolean {
  return override === 'auto' ? authoredLoop : override === 'loop';
}
