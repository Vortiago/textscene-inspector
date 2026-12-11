import { describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Mesh, NumberKeyframeTrack } from 'three';
import { mixerOutputs } from './mixerOutputs';

function publishBlendShapes(weights: number[]) {
  const mesh = new Mesh();
  mesh.name = 'Shape';
  mesh.morphTargetInfluences = weights;
  const clip = new AnimationClip('raise', 1, [
    new NumberKeyframeTrack('Shape.morphTargetInfluences', [0], weights),
  ]);
  const action = new AnimationMixer(mesh).clipAction(clip);
  mixerOutputs(new Map([['raise', action]])).blendShapes!();
}

describe('mixerOutputs blend shape cutoff', () => {
  it('preserves weights outside the cutoff', () => {
    const weights = [0.5, -0.5];
    publishBlendShapes(weights);
    expect(weights).toEqual([0.5, -0.5]);
  });

  it('clears a weight that cannot produce a morph contribution', () => {
    const weights = [NaN];
    publishBlendShapes(weights);
    expect(weights).toEqual([0]);
  });

  it('includes the float cutoff in both directions', () => {
    const weights = [Math.fround(0.0001), 0.00010001, -Math.fround(0.0001), -0.00010001];
    publishBlendShapes(weights);
    expect(weights).toEqual([0, 0.00010001, 0, -0.00010001]);
  });
});
