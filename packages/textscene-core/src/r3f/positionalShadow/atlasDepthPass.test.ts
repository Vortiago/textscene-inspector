import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SplitSunLight } from '../directionalShadow/splitSun';
import { drawProjectedShadows, type ThreeShadowPass } from './atlasDepthPass';
import { sunCasterBias } from './atlasDepthMaterials';

const suns: SplitSunLight[] = [];

function sun(casterBias: number): SplitSunLight {
  const light = new SplitSunLight();
  light.shadow.casterBias = casterBias;
  suns.push(light);
  return light;
}

afterEach(() => {
  for (const light of suns.splice(0)) light.dispose();
});

/** Each draw of the pass: the casters' biases of the lights it drew, and the uniform it drew with. */
function drawsOf(lights: SplitSunLight[]): [number[], number][] {
  const draws: [number[], number][] = [];
  const pass: ThreeShadowPass = {
    shadowMap: { needsUpdate: false } as THREE.WebGLShadowMap,
    draw: (drawn) => {
      draws.push([drawn.map((light) => (light as SplitSunLight).shadow.casterBias), sunCasterBias.value]);
    },
  };
  drawProjectedShadows(pass, lights, new THREE.Scene(), new THREE.PerspectiveCamera());
  return draws;
}

describe('drawProjectedShadows', () => {
  it('draws the suns with no caster bias in one pass', () => {
    expect(drawsOf([sun(0), sun(0)])).toEqual([[[0, 0], 0]]);
  });

  it('draws each sun with a caster bias alone, with its own bias', () => {
    expect(drawsOf([sun(0.005), sun(0), sun(0.02)])).toEqual([
      [[0], 0],
      [[0.005], 0.005],
      [[0.02], 0.02],
    ]);
  });

  it('leaves the caster bias at zero for the passes after it (edge case)', () => {
    drawsOf([sun(0.005)]);
    expect(sunCasterBias.value).toBe(0);
  });
});
