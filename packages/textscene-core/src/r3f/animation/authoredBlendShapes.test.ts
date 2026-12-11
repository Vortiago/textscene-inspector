import { describe, expect, it } from 'vitest';
import { Object3D } from 'three';
import {
  resetAuthoredBlendShapes,
  restoreAuthoredBlendShapes,
  writeAuthoredBlendShape,
} from './authoredBlendShapes';

describe('authoredBlendShapes', () => {
  it('restores the edited slot without overwriting an unrelated shape', () => {
    const root = new Object3D();
    const influences = [0, 0.75];
    writeAuthoredBlendShape(root, influences, 0, 0.5);
    influences[0] = 1;

    restoreAuthoredBlendShapes(root);

    expect(influences).toEqual([0.5, 0.75]);
  });

  it('does not touch the pose of an instance without authored weights', () => {
    const root = new Object3D();
    const sibling = new Object3D();
    const influences = [0];
    writeAuthoredBlendShape(root, influences, 0, 0.5);

    resetAuthoredBlendShapes(sibling);
    restoreAuthoredBlendShapes(sibling);

    expect(influences).toEqual([0.5]);
  });

  it('remembers a removed slot without interrupting playback on later edits', () => {
    const root = new Object3D();
    const influences = [0];
    writeAuthoredBlendShape(root, influences, 0, 0.5);
    resetAuthoredBlendShapes(root);
    expect(influences).toEqual([0]);

    influences[0] = 0.75;
    resetAuthoredBlendShapes(root);
    expect(influences).toEqual([0.75]);

    restoreAuthoredBlendShapes(root);
    expect(influences).toEqual([0]);
  });
});
