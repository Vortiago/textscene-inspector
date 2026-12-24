import { AnimationClip, AnimationMixer, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { contributesToPose } from './contributesToPose';

function newAction() {
  return new AnimationMixer(new Object3D()).clipAction(new AnimationClip('walk', 1, []));
}

describe('contributesToPose', () => {
  it('is true for an action that plays, and for one that a pause holds', () => {
    const action = newAction().play();
    expect(contributesToPose(action)).toBe(true);
    action.paused = true;
    expect(contributesToPose(action)).toBe(true);
  });

  it('is false before a play and after a stop', () => {
    const action = newAction();
    expect(contributesToPose(action)).toBe(false);
    action.play().stop();
    expect(contributesToPose(action)).toBe(false);
  });

  it('is false for an action with no weight, and for a disabled one', () => {
    expect(contributesToPose(newAction().play().setEffectiveWeight(0))).toBe(false);
    const disabled = newAction().play();
    disabled.enabled = false;
    expect(contributesToPose(disabled)).toBe(false);
  });
});
