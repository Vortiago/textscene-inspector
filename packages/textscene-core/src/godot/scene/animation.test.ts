import { describe, it, expect } from 'vitest';
import {
  ANIMATION_CALLBACK_MODE_DISCRETE_HINT_NAMES,
  ANIMATION_CALLBACK_MODE_DISCRETE_NAMES,
  ANIMATION_CALLBACK_MODE_METHOD_HINT_NAMES,
  ANIMATION_CALLBACK_MODE_METHOD_NAMES,
  ANIMATION_CALLBACK_MODE_PROCESS_HINT_NAMES,
  ANIMATION_CALLBACK_MODE_PROCESS_NAMES,
  isBuiltClipKey,
  isLibraryKey,
} from './animation.js';

describe('isLibraryKey', () => {
  it.each([
    ['libraries', true],
    ['libraries/', true],
    ['libraries/extra', true],
    ['anims/walk', false],
    ['speed_scale', false],
  ])('reads %s as %s', (key, expected) => {
    expect(isLibraryKey(key)).toBe(expected);
  });
});

describe('isBuiltClipKey', () => {
  it.each([
    ['anims/walk', true],
    ['anims/', true],
    ['anims', false],
    ['libraries/walk', false],
  ])('reads %s as %s', (key, expected) => {
    expect(isBuiltClipKey(key)).toBe(expected);
  });
});

describe('AnimationMixer callback mode names', () => {
  it('names each process mode without its prefix', () => {
    expect(ANIMATION_CALLBACK_MODE_PROCESS_NAMES).toEqual({ 0: 'PHYSICS', 1: 'IDLE', 2: 'MANUAL' });
  });

  it('names each method mode without its prefix', () => {
    expect(ANIMATION_CALLBACK_MODE_METHOD_NAMES).toEqual({ 0: 'DEFERRED', 1: 'IMMEDIATE' });
  });

  it('names each discrete mode without its prefix', () => {
    expect(ANIMATION_CALLBACK_MODE_DISCRETE_NAMES).toEqual({
      0: 'DOMINANT',
      1: 'RECESSIVE',
      2: 'FORCE_CONTINUOUS',
    });
  });

  it('names each mode as the inspector hint prints it (animation_mixer.cpp:2471-2473)', () => {
    expect(ANIMATION_CALLBACK_MODE_PROCESS_HINT_NAMES).toEqual({ 0: 'Physics', 1: 'Idle', 2: 'Manual' });
    expect(ANIMATION_CALLBACK_MODE_METHOD_HINT_NAMES).toEqual({ 0: 'Deferred', 1: 'Immediate' });
    expect(ANIMATION_CALLBACK_MODE_DISCRETE_HINT_NAMES).toEqual({
      0: 'Dominant',
      1: 'Recessive',
      2: 'Force Continuous',
    });
  });
});
