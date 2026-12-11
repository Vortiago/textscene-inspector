import { describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Object3D } from 'three';
import {
  resetAuthoredBlendShapes,
  trackBlendShapePlayback,
  writeAuthoredBlendShape,
} from './authoredBlendShapes';

describe('authoredBlendShapes', () => {
  it('clears only the edited slots of the authored instance', () => {
    const root = new Object3D();
    const sibling = new Object3D();
    const influences = [0, 0.75];
    writeAuthoredBlendShape(root, influences, 0, 0.5);

    resetAuthoredBlendShapes(sibling);
    expect(influences).toEqual([0.5, 0.75]);

    resetAuthoredBlendShapes(root);
    expect(influences).toEqual([0, 0.75]);
  });

  it('waits for the last mixer before restoring the newest file weights', () => {
    const root = new Object3D();
    const influences = [0, 0];
    const clip = new AnimationClip('raise');
    const first = new AnimationMixer(root).clipAction(clip).play();
    const second = new AnimationMixer(root).clipAction(clip).play();
    const updateFirst = trackBlendShapePlayback(influences, [first]);
    const updateSecond = trackBlendShapePlayback(influences, [second]);
    writeAuthoredBlendShape(root, influences, 0, 0.25);
    updateFirst();
    updateSecond();

    influences[0] = 0.5;
    influences[1] = 0.75;
    resetAuthoredBlendShapes(root);
    writeAuthoredBlendShape(root, influences, 1, 1);
    expect(influences).toEqual([0.5, 0.75]);

    first.stop();
    updateFirst();
    expect(influences).toEqual([0.5, 0.75]);

    second.stop();
    updateSecond();
    expect(influences).toEqual([0, 1]);
  });
});
