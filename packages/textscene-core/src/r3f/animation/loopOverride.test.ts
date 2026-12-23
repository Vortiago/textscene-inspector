import { describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, LoopOnce, LoopPingPong, LoopRepeat, Object3D } from 'three';
import { AnimationLoopMode } from '../../godot/scene/animation';
import type { LoopOverride } from '../contexts/AnimationTransportContext';
import { setClipLoopMode } from './clipLoopMode';
import { applyLoopOverride, loopsUnderOverride } from './loopOverride';

function actionOf(loopMode: number) {
  const clip = new AnimationClip('walk', 1, []);
  setClipLoopMode(clip, loopMode);
  return new AnimationMixer(new Object3D()).clipAction(clip);
}

/** The loop of an action whose clip has `loopMode`, under `override`. */
function loopUnder(override: LoopOverride, loopMode: number) {
  const action = actionOf(loopMode);
  applyLoopOverride(action, override);
  const { loop, repetitions, clampWhenFinished } = action;
  return { loop, repetitions, clampWhenFinished };
}

describe('applyLoopOverride', () => {
  const ONE_CLAMPED_PASS = { loop: LoopOnce, repetitions: 1, clampWhenFinished: true };
  const REPEAT = { loop: LoopRepeat, repetitions: Infinity, clampWhenFinished: false };
  const PING_PONG = { loop: LoopPingPong, repetitions: Infinity, clampWhenFinished: false };
  const VALUE_OUTSIDE_THE_ENUM = 7;

  it.each([
    [AnimationLoopMode.NONE, ONE_CLAMPED_PASS],
    [AnimationLoopMode.LINEAR, REPEAT],
    [AnimationLoopMode.PINGPONG, PING_PONG],
    [VALUE_OUTSIDE_THE_ENUM, ONE_CLAMPED_PASS],
  ])("'auto' plays a clip of loop mode %i as Godot does", (loopMode, settings) => {
    expect(loopUnder('auto', loopMode)).toEqual(settings);
  });

  it("'once' forces one clamped pass on a clip that loops", () => {
    expect(loopUnder('once', AnimationLoopMode.PINGPONG)).toEqual(ONE_CLAMPED_PASS);
  });

  it("'loop' forces an infinite repeat on a clip that does not loop", () => {
    expect(loopUnder('loop', AnimationLoopMode.NONE)).toEqual(REPEAT);
  });
});

describe('loopsUnderOverride', () => {
  it("'once' never repeats, even when the authored clip loops", () => {
    expect(loopsUnderOverride('once', true)).toBe(false);
  });

  it("'once' stays non-repeating when the authored clip already doesn't loop", () => {
    expect(loopsUnderOverride('once', false)).toBe(false);
  });

  it("'loop' always repeats, even when the authored clip doesn't loop", () => {
    expect(loopsUnderOverride('loop', false)).toBe(true);
  });

  it("'loop' stays repeating when the authored clip already loops", () => {
    expect(loopsUnderOverride('loop', true)).toBe(true);
  });

  it("'auto' passes the authored loop flag through unchanged (true)", () => {
    expect(loopsUnderOverride('auto', true)).toBe(true);
  });

  it("'auto' passes the authored loop flag through unchanged (false)", () => {
    expect(loopsUnderOverride('auto', false)).toBe(false);
  });
});
