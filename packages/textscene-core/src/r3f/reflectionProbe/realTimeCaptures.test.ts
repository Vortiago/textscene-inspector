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
  it.each([
    { face: 1, left: 2 },
    { face: 2, left: 1 },
  ])('takes the six renders with mask $face and leaves the six with mask $left', ({ face, left }) => {
    const scene = sceneNoting(1, 2);
    expect(Array.from({ length: 7 }, () => takeRealTimeCapture(scene, face))).toEqual([
      ...Array<boolean>(6).fill(true),
      false,
    ]);
    expect(nextMasks(scene, 7)).toEqual([...Array<number>(6).fill(left), undefined]);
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
