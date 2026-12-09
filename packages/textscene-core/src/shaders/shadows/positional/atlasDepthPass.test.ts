import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SplitSunLight } from '../directional/splitSun';
import {
  drawDualParaboloidShadows,
  drawProjectedShadows,
  type DualParaboloidLight,
  type ThreeShadowPass,
} from './atlasDepthPass';
import { AtlasOmniShadow } from './atlasOmniShadow';
import type { ParaboloidHalfLight } from './dualParaboloidShadow';
import { sunCasterBias } from './atlasDepthKinds';
import { passCastNow } from '../../pipeline/shadowCasters';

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

  it('draws each frame from the same arrays, so the pass makes no array per frame', () => {
    const lights = [sun(0), sun(0.005)];
    const drawnArrays = () => {
      const arrays: unknown[] = [];
      const pass: ThreeShadowPass = {
        shadowMap: { needsUpdate: false } as THREE.WebGLShadowMap,
        draw: (drawn) => void arrays.push(drawn),
      };
      drawProjectedShadows(pass, lights, new THREE.Scene(), new THREE.PerspectiveCamera());
      return arrays;
    };
    const first = drawnArrays();
    const second = drawnArrays();
    expect(second).toHaveLength(2);
    second.forEach((array, index) => expect(array).toBe(first[index]));
  });

  it('leaves the caster bias at zero for the passes after it (edge case)', () => {
    drawsOf([sun(0.005)]);
    expect(sunCasterBias.value).toBe(0);
  });
});

describe('drawDualParaboloidShadows', () => {
  /** An omni light in Dual Paraboloid mode. */
  function paraboloidLight(): DualParaboloidLight {
    const light = new THREE.PointLight(0xffffff, 1, 5);
    const shadow = new AtlasOmniShadow();
    shadow.setShadowMode(light, true);
    light.shadow = shadow;
    return light as DualParaboloidLight;
  }

  /** A caster of `side` with a draw hook, and what each draw of the pass saw on it. */
  function drawsOn(side: THREE.Side, shadowSide: THREE.Side | null = null, hasDrawHook = true) {
    const material = new THREE.MeshBasicMaterial({ side });
    material.shadowSide = shadowSide;
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), material);
    caster.castShadow = true;
    if (hasDrawHook) caster.onBeforeShadow = () => {};
    const scene = new THREE.Scene().add(caster);
    const draws: { passes: number[]; depthSide: number; shadowSide: THREE.Side | null }[] = [];
    const pass: ThreeShadowPass = {
      shadowMap: { needsUpdate: false } as THREE.WebGLShadowMap,
      draw: (drawn) =>
        void draws.push({
          passes: drawn.map((light) => (light as ParaboloidHalfLight).shadow.pass),
          depthSide: passCastNow()!.paraboloidSide,
          shadowSide: material.shadowSide,
        }),
    };
    drawDualParaboloidShadows(
      pass,
      [paraboloidLight(), paraboloidLight()],
      scene,
      new THREE.PerspectiveCamera()
    );
    return { draws, material, caster };
  }

  it('draws each pass of every light together, as the cast of its side', () => {
    const { draws } = drawsOn(THREE.FrontSide);
    expect(draws.map(({ passes, depthSide }) => [passes, depthSide])).toEqual([
      [[0, 0], 1],
      [[1, 1], -1],
    ]);
  });

  it('culls the other face in the second pass, which turns z over, as the draw hooks read the side', () => {
    const { draws } = drawsOn(THREE.FrontSide);
    expect(draws.map(({ shadowSide }) => shadowSide)).toEqual([null, THREE.BackSide]);
  });

  it("turns over the face three's own draw culls, for a caster with no draw hook", () => {
    const { draws } = drawsOn(THREE.FrontSide, null, false);
    expect(draws.map(({ shadowSide }) => shadowSide)).toEqual([null, THREE.FrontSide]);
  });

  it('turns over a shadow side the material sets itself (edge case)', () => {
    const { draws } = drawsOn(THREE.FrontSide, THREE.FrontSide);
    expect(draws.map(({ shadowSide }) => shadowSide)).toEqual([THREE.FrontSide, THREE.BackSide]);
  });

  it('gives each caster back its own shadow side and depth material (edge case)', () => {
    const { material, caster } = drawsOn(THREE.DoubleSide, THREE.BackSide);
    expect(material.shadowSide).toBe(THREE.BackSide);
    expect(caster.customDepthMaterial).toBeUndefined();
  });
});
