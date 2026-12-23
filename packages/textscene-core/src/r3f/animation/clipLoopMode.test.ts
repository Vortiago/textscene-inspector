import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { clipLoopMode, setClipLoopMode } from './clipLoopMode';

describe('clipLoopMode', () => {
  it('reads back the mode the processor set', () => {
    const clip = new THREE.AnimationClip('walk', 1, []);
    setClipLoopMode(clip, AnimationLoopMode.PINGPONG);
    expect(clipLoopMode(clip)).toBe(AnimationLoopMode.PINGPONG);
  });

  it('reads a clip nobody set as LOOP_NONE, the Animation default', () => {
    expect(clipLoopMode(new THREE.AnimationClip('walk', 1, []))).toBe(AnimationLoopMode.NONE);
  });

  it('reads the mode set last, as an import sets its own over the one of the file', () => {
    const clip = new THREE.AnimationClip('walk', 1, []);
    setClipLoopMode(clip, AnimationLoopMode.LINEAR);
    setClipLoopMode(clip, AnimationLoopMode.NONE);
    expect(clipLoopMode(clip)).toBe(AnimationLoopMode.NONE);
  });

  it('survives a clip clone', () => {
    const clip = new THREE.AnimationClip('walk', 1, []);
    setClipLoopMode(clip, AnimationLoopMode.LINEAR);
    expect(clipLoopMode(clip.clone())).toBe(AnimationLoopMode.LINEAR);
  });
});
