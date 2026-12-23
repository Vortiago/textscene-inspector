/**
 * The preview loop override as a THREE action's loop, shared by every driver:
 * 'once' is one clamped pass, 'loop' repeats, and 'auto' keeps the authored
 * setting (a Godot `loop_mode` through `loopSettingsFor`).
 */
import {
  LoopOnce,
  LoopPingPong,
  LoopRepeat,
  type AnimationAction,
  type AnimationActionLoopStyles,
} from 'three';
import { AnimationLoopMode } from '../../godot/scene/animation.js';
import { clipLoopMode } from './clipLoopMode.js';
import type { LoopOverride } from '../contexts/AnimationTransportContext.js';

interface ActionLoopSettings {
  loop: AnimationActionLoopStyles;
  repetitions: number;
  clampWhenFinished: boolean;
}

/** 'once': a single pass, clamped at the last frame instead of snapping back. */
const LOOP_ONCE_SETTINGS: ActionLoopSettings = Object.freeze({
  loop: LoopOnce,
  repetitions: 1,
  clampWhenFinished: true,
});

/** 'loop', and a LOOP_LINEAR clip: infinite linear repeat. */
const LOOP_REPEAT_SETTINGS: ActionLoopSettings = Object.freeze({
  loop: LoopRepeat,
  repetitions: Infinity,
  clampWhenFinished: false,
});

/** LOOP_PINGPONG: infinite bounce between the first and last key. */
const LOOP_PINGPONG_SETTINGS: ActionLoopSettings = Object.freeze({
  loop: LoopPingPong,
  repetitions: Infinity,
  clampWhenFinished: false,
});

/**
 * A value outside the enum plays once, as LOOP_NONE.
 * @perFrame
 */
function loopSettingsFor(loopMode: number): ActionLoopSettings {
  switch (loopMode) {
    case AnimationLoopMode.PINGPONG:
      return LOOP_PINGPONG_SETTINGS;
    case AnimationLoopMode.LINEAR:
      return LOOP_REPEAT_SETTINGS;
    default:
      return LOOP_ONCE_SETTINGS;
  }
}

/**
 * @canonical The loop of a clip's action, from the clip's loop mode or the override in its place
 * @perFrame
 */
export function applyLoopOverride(action: AnimationAction, override: LoopOverride): void {
  const settings = loopSettingsUnder(override, clipLoopMode(action.getClip()));
  action.setLoop(settings.loop, settings.repetitions);
  action.clampWhenFinished = settings.clampWhenFinished;
}

/** @perFrame */
function loopSettingsUnder(override: LoopOverride, loopMode: number): ActionLoopSettings {
  if (override === 'auto') return loopSettingsFor(loopMode);
  return override === 'once' ? LOOP_ONCE_SETTINGS : LOOP_REPEAT_SETTINGS;
}

/**
 * Whether a clip repeats under the override, for a driver with no THREE action,
 * such as AnimatedSprite2D. A clip that does not repeat holds its last frame.
 * @perFrame
 */
export function loopsUnderOverride(override: LoopOverride, authoredLoop: boolean): boolean {
  return override === 'auto' ? authoredLoop : override === 'loop';
}
