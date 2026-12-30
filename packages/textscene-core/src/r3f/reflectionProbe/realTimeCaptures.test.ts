import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  noteRealTimeProbes,
  realTimeSkyState,
  registerCapturedSky,
  stepSkippedCaptures,
  takeRealTimeCapture,
} from './realTimeCaptures';
import { recordedSky, worldScene } from './realTimeCaptures.testkit';

const WORLD = {};
const CAMERA = {};

/** A world whose own sky records its steps, over ALWAYS probes of `cullMasks`. */
async function worldNoting(...cullMasks: number[]) {
  const scene = await worldScene(WORLD);
  const sky = recordedSky(scene, WORLD);
  noteRealTimeProbes(scene, cullMasks);
  return { scene, sky };
}

const sixOf = (cullMask: number) => Array<number>(6).fill(cullMask);

describe('stepSkippedCaptures', () => {
  it('steps the sky with the mask of each face, one probe after the other', async () => {
    const { scene, sky } = await worldNoting(2, 0);
    stepSkippedCaptures(scene);
    expect(sky.steps).toEqual([...sixOf(2), ...sixOf(0)]);
  });

  it('steps for each render once', async () => {
    const { scene, sky } = await worldNoting(1);
    stepSkippedCaptures(scene);
    stepSkippedCaptures(scene);
    expect(sky.steps).toEqual(sixOf(1));
  });

  it("steps no sky of another Environment than the world's own", async () => {
    const { scene } = await worldNoting(1);
    const camera = recordedSky(scene, CAMERA);
    stepSkippedCaptures(scene);
    expect(camera.steps).toEqual([]);
  });

  it('steps nothing in a scene with no ALWAYS probe (edge case)', async () => {
    const { scene, sky } = await worldNoting();
    stepSkippedCaptures(scene);
    expect(sky.steps).toEqual([]);
  });
});

describe('takeRealTimeCapture', () => {
  it.each([
    { face: 1, left: 2 },
    { face: 2, left: 1 },
  ])('takes the six renders with mask $face and leaves the six with mask $left', async ({ face, left }) => {
    const { scene, sky } = await worldNoting(1, 2);
    expect(Array.from({ length: 7 }, () => takeRealTimeCapture(scene, face))).toEqual([
      ...Array<boolean>(6).fill(true),
      false,
    ]);
    stepSkippedCaptures(scene);
    expect(sky.steps).toEqual(sixOf(left));
  });

  it('takes none for a mask that no probe has', async () => {
    const { scene } = await worldNoting(1);
    expect(takeRealTimeCapture(scene, 4)).toBe(false);
  });

  it('takes none in a scene with no ALWAYS probe (edge case)', () => {
    expect(takeRealTimeCapture(new THREE.Scene(), 1)).toBe(false);
  });
});

describe('noteRealTimeProbes', () => {
  it('drops what the last frame left', async () => {
    const { scene, sky } = await worldNoting(1, 2);
    noteRealTimeProbes(scene, [4]);
    stepSkippedCaptures(scene);
    expect(sky.steps).toEqual(sixOf(4));
  });
});

describe('realTimeSkyState', () => {
  it("is the state of the world's own sky", async () => {
    const scene = await worldScene(WORLD);
    recordedSky(scene, CAMERA, 'camera');
    recordedSky(scene, WORLD, 'world');
    expect(realTimeSkyState(scene)).toBe('world');
  });

  it('is empty in a world that owns no Environment', async () => {
    const scene = await worldScene(null);
    recordedSky(scene, CAMERA, 'camera');
    expect(realTimeSkyState(scene)).toBe('');
  });
});

describe('registerCapturedSky', () => {
  const skyIn = (state: string) => ({ step: () => undefined, state: () => state });

  it('names the sky an ALWAYS probe captures', async () => {
    const scene = await worldScene(WORLD);
    registerCapturedSky(scene, WORLD, skyIn('sky'));
    expect(realTimeSkyState(scene)).toBe('sky');
  });

  it('names no sky once its cleanup runs', async () => {
    const scene = await worldScene(WORLD);
    registerCapturedSky(scene, WORLD, skyIn('sky'))();
    expect(realTimeSkyState(scene)).toBe('');
  });

  it('keeps the sky that replaced another, whose cleanup runs late (edge case)', async () => {
    const scene = await worldScene(WORLD);
    const removeOld = registerCapturedSky(scene, WORLD, skyIn('old'));
    registerCapturedSky(scene, WORLD, skyIn('new'));
    removeOld();
    expect(realTimeSkyState(scene)).toBe('new');
  });
});
