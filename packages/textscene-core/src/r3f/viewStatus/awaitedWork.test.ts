import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  noteFramesToConverge,
  probesAwaitingCapture,
  skiesBehindChange,
  takeFramesToConverge,
} from './awaitedWork';

const renderer = () => ({}) as THREE.WebGLRenderer;

describe('awaited work', () => {
  it('awaits while an owner notes work it lacks', () => {
    const gl = renderer();
    probesAwaitingCapture.note(gl, new THREE.Scene(), true);

    expect(probesAwaitingCapture.isAwaiting(gl)).toBe(true);
  });

  it('awaits while any owner awaits, though a later owner has its work', () => {
    const gl = renderer();
    probesAwaitingCapture.note(gl, new THREE.Scene(), true);
    probesAwaitingCapture.note(gl, new THREE.Scene(), false);

    expect(probesAwaitingCapture.isAwaiting(gl)).toBe(true);
  });

  it('awaits nothing once each owner has its work (edge case)', () => {
    const gl = renderer();
    const world = new THREE.Scene();
    probesAwaitingCapture.note(gl, world, true);
    probesAwaitingCapture.note(gl, world, false);

    expect(probesAwaitingCapture.isAwaiting(gl)).toBe(false);
  });

  it('keeps the work of one kind apart from another', () => {
    const gl = renderer();
    probesAwaitingCapture.note(gl, new THREE.Scene(), true);

    expect(skiesBehindChange.isAwaiting(gl)).toBe(false);
  });
});

describe('the frames a view needs to converge', () => {
  it('are the most a pass noted while the frame drew', () => {
    const gl = renderer();
    noteFramesToConverge(gl, 3);
    noteFramesToConverge(gl, 16);
    noteFramesToConverge(gl, 1);

    expect(takeFramesToConverge(gl)).toBe(16);
  });

  it('are none of another view', () => {
    noteFramesToConverge(renderer(), 16);

    expect(takeFramesToConverge(renderer())).toBe(0);
  });

  it('last one frame, so a SubViewport that draws once holds no later frame back (edge case)', () => {
    const gl = renderer();
    noteFramesToConverge(gl, 16);
    takeFramesToConverge(gl);

    expect(takeFramesToConverge(gl)).toBe(0);
  });
});
