import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { areProbesAwaitingCapture, noteProbesAwaitingCapture } from './probesAwaitingCapture';

const renderer = () => ({}) as THREE.WebGLRenderer;

describe('probes awaiting capture', () => {
  it('awaits while a world notes an uncaptured probe', () => {
    const gl = renderer();
    noteProbesAwaitingCapture(gl, new THREE.Scene(), true);

    expect(areProbesAwaitingCapture(gl)).toBe(true);
  });

  it('awaits while any world awaits, though a later world has captured', () => {
    const gl = renderer();
    noteProbesAwaitingCapture(gl, new THREE.Scene(), true);
    noteProbesAwaitingCapture(gl, new THREE.Scene(), false);

    expect(areProbesAwaitingCapture(gl)).toBe(true);
  });

  it('awaits nothing once each world has captured (edge case)', () => {
    const gl = renderer();
    const world = new THREE.Scene();
    noteProbesAwaitingCapture(gl, world, true);
    noteProbesAwaitingCapture(gl, world, false);

    expect(areProbesAwaitingCapture(gl)).toBe(false);
  });
});
