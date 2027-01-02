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
import { castCullOf, passCastNow } from '../../pipeline/shadowCasters';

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
    casters: [],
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
        casters: [],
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

  /** three's shadow side for a material (r187 `WebGLShadowMap.js:51`, `:490`). */
  const THREE_SHADOW_SIDE: Record<number, THREE.Side> = {
    [THREE.FrontSide]: THREE.BackSide,
    [THREE.BackSide]: THREE.FrontSide,
    [THREE.DoubleSide]: THREE.DoubleSide,
  };

  /** A draw hook that keeps the cull Godot's pass gives the material, as `castGodotShadows` does. */
  const godotCull: THREE.Object3D['onBeforeShadow'] = (_r, object, _c, _s, _g, depth) => {
    depth.side = castCullOf((object as unknown as THREE.Mesh).material as THREE.Material);
  };

  /** A caster of `material`, with Godot's draw hook or none. */
  function casterOf(material: THREE.Material, hasDrawHook: boolean): THREE.Mesh {
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), material);
    caster.castShadow = true;
    if (hasDrawHook) caster.onBeforeShadow = godotCull;
    return caster;
  }

  /** The face each caster's depth draw keeps in each pass, drawn as three's pass draws it. */
  function sidesDrawn(casters: THREE.Mesh[]) {
    const scene = new THREE.Scene().add(...casters);
    const sides: THREE.Side[][] = [];
    const passes: [number[], number][] = [];
    const depth = new THREE.MeshDepthMaterial();
    const pass: ThreeShadowPass = {
      casters,
      shadowMap: { needsUpdate: false } as THREE.WebGLShadowMap,
      draw: (drawn) => {
        passes.push([
          drawn.map((light) => (light as ParaboloidHalfLight).shadow.pass),
          passCastNow()!.paraboloidSide,
        ]);
        sides.push(
          casters.map((caster) => {
            const material = caster.material as THREE.Material;
            depth.side = material.shadowSide ?? THREE_SHADOW_SIDE[material.side]!;
            const none = null as never;
            caster.onBeforeShadow(none, caster as never, none, none, caster.geometry, depth, none);
            return depth.side;
          })
        );
      },
    };
    drawDualParaboloidShadows(
      pass,
      [paraboloidLight(), paraboloidLight()],
      scene,
      new THREE.PerspectiveCamera()
    );
    return { sides, passes };
  }

  const front = () => new THREE.MeshBasicMaterial({ side: THREE.FrontSide });

  it('draws each pass of every light together, as the cast of its side', () => {
    expect(sidesDrawn([casterOf(front(), true)]).passes).toEqual([
      [[0, 0], 1],
      [[1, 1], -1],
    ]);
  });

  it('culls the other face in the second pass, which turns z over', () => {
    expect(sidesDrawn([casterOf(front(), true)]).sides).toEqual([[THREE.FrontSide], [THREE.BackSide]]);
  });

  it("turns over the face three's own draw culls, for a caster with no draw hook", () => {
    expect(sidesDrawn([casterOf(front(), false)]).sides).toEqual([[THREE.BackSide], [THREE.FrontSide]]);
  });

  it('turns each caster over by its own rule when a hooked and a plain caster share a material', () => {
    const material = front();
    const { sides } = sidesDrawn([casterOf(material, true), casterOf(material, false)]);
    expect(sides).toEqual([
      [THREE.FrontSide, THREE.BackSide],
      [THREE.BackSide, THREE.FrontSide],
    ]);
  });

  it('writes nothing to a caster material, and gives each caster back its hook and depth (edge case)', () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.shadowSide = THREE.BackSide;
    const caster = casterOf(material, false);
    sidesDrawn([caster]);
    expect([material.shadowSide, caster.customDepthMaterial, caster.onBeforeShadow]).toEqual([
      THREE.BackSide,
      undefined,
      THREE.Object3D.prototype.onBeforeShadow,
    ]);
  });
});
