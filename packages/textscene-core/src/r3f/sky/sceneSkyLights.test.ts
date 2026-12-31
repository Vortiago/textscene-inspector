import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawInDebugMode } from '../debugDraw/debugDraw.testkit';
import { setCameraCullMask, visualLayersUserData } from '../visualLayers';
import { ExposedSkyLights, readSkyLights, skyLightsMask } from './sceneSkyLights';

/** A scene with one sun on each of `layers`, whose energies are their tree order from 1. */
function sunsOn(...layers: number[]): THREE.Scene {
  const scene = new THREE.Scene();
  layers.forEach((mask, index) => {
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI * (index + 1));
    sun.userData = visualLayersUserData(mask);
    scene.add(sun);
  });
  return scene;
}

const energiesSeenBy = (scene: THREE.Scene, cullMask: number) =>
  readSkyLights(scene, null)
    .seenBy(cullMask)
    .lights.map(({ energy }) => Math.round(energy));

describe('readSkyLights', () => {
  it('gives a camera the lights on its mask, in tree order', () => {
    const scene = sunsOn(1, 2, 3, 4);

    expect([1, 2, 3, 4].map((mask) => energiesSeenBy(scene, mask))).toEqual([[1, 3], [2, 3], [1, 2, 3], [4]]);
  });

  it('gives the four slots to lights the camera draws (edge case)', () => {
    expect(energiesSeenBy(sunsOn(2, 2, 1, 1, 1, 1, 1), 1)).toEqual([3, 4, 5, 6]);
  });

  it('gives a camera with a mask of 0 no light (error case)', () => {
    expect(readSkyLights(sunsOn(1), null).seenBy(0)).toEqual({ lights: [], key: '' });
  });

  it('answers the lights it read before while they hold still', () => {
    const scene = sunsOn(1, 2);
    const first = readSkyLights(scene, null);

    expect(readSkyLights(scene, first)).toBe(first);
  });

  it('answers new lights once a light moves to another layer', () => {
    const scene = sunsOn(1, 2);
    const first = readSkyLights(scene, null);
    scene.children[0]!.userData = visualLayersUserData(2);

    expect(readSkyLights(scene, first).seenBy(1).lights).toEqual([]);
  });
});

describe('skyLightsMask', () => {
  it.each([
    [DebugDraw.DISABLED, 5],
    [DebugDraw.LIGHTING, 5],
    [DebugDraw.UNSHADED, 0],
  ])('under debug_draw %i is %i for a camera with a cull mask of 5', (mode, mask) => {
    const camera = new THREE.PerspectiveCamera();
    setCameraCullMask(camera, 5);
    expect(drawInDebugMode(mode, () => skyLightsMask(camera))).toBe(mask);
  });
});

describe('ExposedSkyLights', () => {
  const sunsOf = (...energies: number[]) =>
    energies.map((energy) => ({
      direction: new THREE.Vector3(0, 0, 1),
      color: new THREE.Color(),
      energy,
      size: 0,
    }));
  const energiesAt = (exposure: number, ...energies: number[]) =>
    new ExposedSkyLights().at(sunsOf(...energies), exposure).map(({ energy }) => energy);

  it('scales the energy of each light by the exposure, a negative one included', () => {
    expect(energiesAt(2, 1, -3)).toEqual([2, -6]);
  });

  it('gives no light for a scene with none (error case)', () => {
    expect(energiesAt(2)).toEqual([]);
  });

  it('gives lights with no energy at an exposure of 0 (edge case)', () => {
    expect(energiesAt(0, 1)).toEqual([0]);
  });

  it('takes the direction, the colour and the size of each light, over those of a render before', () => {
    const exposed = new ExposedSkyLights();
    exposed.at(sunsOf(1), 1);
    const sun = {
      direction: new THREE.Vector3(1, 0, 0),
      color: new THREE.Color(1, 0, 0),
      energy: 1,
      size: 0.5,
    };
    expect(exposed.at([sun], 1)).toEqual([sun]);
  });

  it('writes renders of two masks and exposures into the same lights, which builds no garbage', () => {
    const exposed = new ExposedSkyLights();
    const lights = exposed.at(sunsOf(1, 2), 1);
    const second = lights[1];
    exposed.at(sunsOf(3), 2);

    expect(exposed.at(sunsOf(1, 2), 1)).toBe(lights);
    expect(lights[1]).toBe(second);
  });

  it('shows no light of a render before that saw more', () => {
    const exposed = new ExposedSkyLights();
    exposed.at(sunsOf(1, 2), 1);

    expect(exposed.at(sunsOf(3), 2).map(({ energy }) => energy)).toEqual([6]);
  });
});
