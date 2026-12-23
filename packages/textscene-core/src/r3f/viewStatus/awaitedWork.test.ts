import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  noteConvergingFrame,
  probesAwaitingCapture,
  skiesBehindChange,
  takeConvergingFrame,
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

describe('a converging frame', () => {
  it('is one that a pass noted while it drew', () => {
    const gl = renderer();
    noteConvergingFrame(gl);

    expect(takeConvergingFrame(gl)).toBe(true);
  });

  it('is no frame of another view', () => {
    noteConvergingFrame(renderer());

    expect(takeConvergingFrame(renderer())).toBe(false);
  });

  it('lasts one frame, so a SubViewport that draws once holds no later frame back (edge case)', () => {
    const gl = renderer();
    noteConvergingFrame(gl);
    takeConvergingFrame(gl);

    expect(takeConvergingFrame(gl)).toBe(false);
  });
});
