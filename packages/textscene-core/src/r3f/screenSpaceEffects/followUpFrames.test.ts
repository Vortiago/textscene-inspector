import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { createViewWork } from '../../resources/viewWork.js';
import { FollowUpFrames } from './followUpFrames';

describe.each([false, true])('last frame with indirect lighting %s', (readsLight) => {
  it('restarts after a load, a live edit and a new projection, then stays idle', () => {
    const frames = new FollowUpFrames(readsLight);
    const camera = new THREE.PerspectiveCamera();
    const work = createViewWork();
    function draw(revision: number) {
      frames.begin(camera, { source: null, revision, transforms: 0, work, quality: DEFAULT_QUALITY }, 1);
      return frames.copied();
    }
    const finish = work.textures.begin();
    const first = draw(1);
    if (readsLight) expect(first).toBeGreaterThan(1);
    else expect(first).toBe(1);
    expect(draw(1)).toBe(first - 1);
    finish();
    expect(draw(1)).toBe(first);
    expect(draw(2)).toBe(first);
    for (let step = 1; step <= first; step++) expect(draw(2)).toBe(first - step);
    expect(draw(2)).toBe(0);
    camera.fov += 10;
    camera.updateProjectionMatrix();
    expect(draw(2)).toBe(first);
    expect(draw(2)).toBe(first - 1);
    work.resources.begin()();
    expect(draw(2)).toBe(first);
  });
});
