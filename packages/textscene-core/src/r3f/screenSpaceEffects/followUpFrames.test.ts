import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FollowUpFrames, IndirectLightFrames } from './followUpFrames';

describe('FollowUpFrames', () => {
  it('asks for a second frame after the first, which reads no last frame', () => {
    expect(new FollowUpFrames().copied()).toBe(true);
  });

  it('asks for no frame after the one it asked for, which reads a settled last frame', () => {
    const frames = new FollowUpFrames();
    frames.copied();

    expect(frames.copied()).toBe(false);
  });

  it('asks again after a later frame, which may draw a changed scene its last frame lags', () => {
    const frames = new FollowUpFrames();
    frames.copied();
    frames.copied();

    expect(frames.copied()).toBe(true);
  });
});

describe('indirect light history', () => {
  it('waits for light from a completed load, a live edit and a new projection, then stays idle', () => {
    const frames = new IndirectLightFrames();
    const camera = new THREE.PerspectiveCamera();
    function draw(revision: number, hasWork: boolean) {
      frames.begin(camera, revision, hasWork);
      return frames.copied();
    }
    const first = draw(1, true);
    expect(first).toBeGreaterThan(1);
    expect(draw(1, true)).toBe(first - 1);
    expect(draw(1, false)).toBe(first);
    expect(draw(2, false)).toBe(first);
    for (let step = 1; step <= first; step++) expect(draw(2, false)).toBe(first - step);
    expect(draw(2, false)).toBe(0);
    camera.fov += 10;
    camera.updateProjectionMatrix();
    expect(draw(2, false)).toBe(first);
  });
});
