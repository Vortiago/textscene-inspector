import { afterEach, describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { canvasShaderTime, pinnedShaderTime, pinShaderTime } from './canvasShaderTime';

describe('CanvasShaderTime', () => {
  it('advances by the step of each frame', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(2, 0.25, 3600);
    expect(time.time).toBe(0.75);
  });

  it('advances once for a frame that two shaders ask for', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(1, 0.5, 3600);
    expect(time.time).toBe(0.5);
  });

  it("wraps at the project's rollover", () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 1.5, 1);
    expect(time.time).toBe(0.5);
  });

  it('keeps its time, wrapped, when the rollover changes', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 2.5, 3600);
    time.advance(2, 0, 2);
    expect(time.time).toBe(0.5);
  });

  it('holds its time through frames of no step', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(2, 0, 3600);
    time.advance(3, 0, 3600);
    expect(time.time).toBe(0.5);
  });

  it('gives the seconds a frame moved its time as its step', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(2, 0.25, 3600);
    expect(time.step).toBe(0.25);
  });

  it('gives a step of 0 for a frame that held its time', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(2, 0, 3600);
    expect(time.step).toBe(0);
  });

  it('gives a step of 0 for a frame that set its time (edge case)', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.set(2, 3, 3600);
    expect(time.step).toBe(0);
  });

  it('keeps the step of a frame that a second shader asks to advance again', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 0.5, 3600);
    time.advance(1, 0.25, 3600);
    expect(time.step).toBe(0.5);
  });

  it("sets its time, wrapped at the project's rollover", () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.set(1, 2.5, 2);
    expect(time.time).toBe(0.5);
  });

  it('counts a jump for a set that moves its time', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.advance(1, 3, 3600);
    time.set(2, 0.75, 3600);
    expect(time.jumps).toBe(1);
  });

  it('counts no jump for a set that holds its time', () => {
    const time = canvasShaderTime({} as THREE.WebGLRenderer);
    time.set(1, 0.75, 3600);
    time.set(2, 0.75, 3600);
    expect(time.jumps).toBe(1);
  });
});

describe('pinShaderTime', () => {
  afterEach(() => pinShaderTime(null));

  it('holds the seconds it pins', () => {
    pinShaderTime(0.75);
    expect(pinnedShaderTime()).toBe(0.75);
  });

  it('frees the pin with null', () => {
    pinShaderTime(0.75);
    pinShaderTime(null);
    expect(pinnedShaderTime()).toBeNull();
  });

  it('pins at 0, a real TIME, not as no pin', () => {
    pinShaderTime(0);
    expect(pinnedShaderTime()).toBe(0);
  });
});
