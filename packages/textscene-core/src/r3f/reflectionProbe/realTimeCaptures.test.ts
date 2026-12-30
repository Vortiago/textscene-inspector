import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { noteRealTimeProbes, takeNextRealTimeCapture, takeRealTimeCapture } from './realTimeCaptures';

function sceneNoting(...cullMasks: number[]): THREE.Scene {
  const scene = new THREE.Scene();
  noteRealTimeProbes(scene, cullMasks);
  return scene;
}

const nextMasks = (scene: THREE.Scene, count: number) =>
  Array.from({ length: count }, () => takeNextRealTimeCapture(scene));

describe('takeNextRealTimeCapture', () => {
  it('answers the mask of each face, one probe after the other', () => {
    expect(nextMasks(sceneNoting(2, 0), 12)).toEqual([2, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0]);
  });

  it('answers undefined once every render is taken', () => {
    expect(nextMasks(sceneNoting(1), 7).at(-1)).toBeUndefined();
  });

  it('answers undefined for a scene with no ALWAYS probe (edge case)', () => {
    expect(takeNextRealTimeCapture(new THREE.Scene())).toBeUndefined();
  });
});

describe('takeRealTimeCapture', () => {
  it('takes a render with the mask of the face and leaves the other probe its six', () => {
    const scene = sceneNoting(1, 2);
    expect(Array.from({ length: 7 }, () => takeRealTimeCapture(scene, 2))).toEqual([
      ...Array<boolean>(6).fill(true),
      false,
    ]);
    expect(nextMasks(scene, 7)).toEqual([1, 1, 1, 1, 1, 1, undefined]);
  });

  it('takes none for a mask that no probe has', () => {
    expect(takeRealTimeCapture(sceneNoting(1), 4)).toBe(false);
  });

  it('takes none in a scene with no ALWAYS probe (edge case)', () => {
    expect(takeRealTimeCapture(new THREE.Scene(), 1)).toBe(false);
  });
});

describe('noteRealTimeProbes', () => {
  it('drops what the last frame left', () => {
    const scene = sceneNoting(1, 2);
    noteRealTimeProbes(scene, [4]);
    expect(nextMasks(scene, 7)).toEqual([4, 4, 4, 4, 4, 4, undefined]);
  });
});
