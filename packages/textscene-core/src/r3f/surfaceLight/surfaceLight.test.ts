import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderList } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { AtlasColour } from '../../shaders/shadows/atlasColour';
import { RepeatedDraw } from '../../shaders/pipeline/repeats/repeatedDraw';
import { setShadowPassHooks, shadowPassHooks } from '../../shaders/shadows/shadowPassHooks';
import { setVisualLayers, visualLayersOf } from '../visualLayers';
import { LIGHT_INTENSITY_SCALE } from '../lightConstants';
import { attachSplitSun } from '../../shaders/shadows/directional/splitSun';
import {
  directionalShadowUserData,
  type DirectionalShadowDeclaration,
} from '../../shaders/shadows/directional/declaration';
import { NO_SHADOW_FADE } from '../../shaders/shadows/directional/splitShadow';
import { dropLight } from '../../shaders/shadows/directional/droppedLight';
import type { DirectionalLight } from '../../shaders/spatial/directionalLights';
import { lightSpecularUserData } from '../lightSpecular/lightSpecular';
import { lightSizeUserData } from '../../shaders/shadows/lightSize';
import { lightBakeModeUserData } from '../lightBakeMode/lightBakeMode';
import { fogLightUserData } from '../fog/fogLightDeclaration';
import { sceneLights } from '../../shaders/shadows/directional/lightLists';
import {
  beginSunRender,
  endSunRender,
  publishSceneSuns,
  releaseSceneSuns,
  renderedSuns,
  sceneHoldsAtMostOneSun,
  sceneSuns,
  surfaceLightCullMask,
  surfaceLightEnergy,
  surfaceLightUserData,
} from './surfaceLight';

const OWN = { cullMask: 6, lightsSurfaces: true };

/** The light's other declarations, which the light buffer reads beside its own. */
const DECLARED = {
  ...lightSpecularUserData(2),
  ...lightSizeUserData(0.25),
  ...lightBakeModeUserData(1),
  ...fogLightUserData({ energy: 3 }),
};

/** A sun at `position` shining at the origin, with `own` declared on it. */
function sun(
  scene: THREE.Scene,
  position: THREE.Vector3Tuple,
  own: typeof OWN | null = OWN
): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight(0xff8040, 2 * LIGHT_INTENSITY_SCALE);
  light.position.set(...position);
  if (own) Object.assign(light.userData, surfaceLightUserData(own), DECLARED);
  scene.add(light);
  scene.updateMatrixWorld(true);
  return light;
}

const SHADOW: DirectionalShadowDeclaration = {
  maxDistance: 100,
  pancakeSize: 20,
  flattensNearCasters: true,
  fadeStart: 0.8,
  depthBias: -0.001,
  casterBias: 0,
  normalBias: 1,
  transmittanceBias: 0,
  filterRadius: 1,
  softShadowAngle: 0.5,
  drawsSoftShadow: true,
  splitCount: 1,
  splitOffsets: [0.1, 0.2, 0.5],
  blendSplits: false,
  sharesAtlas: true,
};

/** A sun of `scene` that declares a shadow with a soft shadow angle. */
function shadowedSun(scene: THREE.Scene): THREE.DirectionalLight {
  const light = sun(scene, [0, 1, 0]);
  Object.assign(light.userData, directionalShadowUserData(SHADOW));
  return light;
}

/** The suns the light pass publishes for one render of `scene`. */
function publishedSuns(scene: THREE.Scene): readonly DirectionalLight[] {
  publishSceneSuns(scene, sceneLights(scene));
  return sceneSuns(scene);
}

/** The one light of `scene` in a render. */
function onlyLight(scene: THREE.Scene): DirectionalLight {
  const lights = publishedSuns(scene);
  expect(lights).toHaveLength(1);
  return lights[0]!;
}

describe('sceneSuns', () => {
  it('keeps raw depth for a repeated draw when only a later member sees the sun', () => {
    const scene = new THREE.Scene();
    const lights = [attachSplitSun(shadowedSun(scene))];
    const first = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const second = first.clone();
    scene.add(first, second);
    setVisualLayers(first, 1);
    setVisualLayers(second, 2);
    const run = new RepeatedDraw(first.geometry);
    run.start(first, 0);
    run.add(second);
    const list = new WebGLRenderList(new WebGLProperties());
    list.unshift(first, run.geometry, first.material, 0, 0, null);
    const colour = new AtlasColour();
    const previous = shadowPassHooks();
    setShadowPassHooks({ ...previous, layers: visualLayersOf, cullMask: surfaceLightCullMask });
    try {
      colour.select(lights, scene, list);
      expect(colour.writesDirectionalColour).toBe(true);
      setVisualLayers(second, 8);
      colour.select(lights, scene, list);
      expect(colour.writesDirectionalColour).toBe(false);
    } finally {
      setShadowPassHooks(previous);
    }
  });

  it('matches a split sun’s raw reads to its declared mask after layer and light edits', () => {
    const scene = new THREE.Scene();
    const light = shadowedSun(scene);
    const lights = [attachSplitSun(light)];
    const list = new WebGLRenderList(new WebGLProperties());
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(mesh);
    list.unshift(mesh, mesh.geometry, mesh.material, 0, 0, null);
    const colour = new AtlasColour();
    const previous = shadowPassHooks();
    setShadowPassHooks({ ...previous, layers: visualLayersOf, cullMask: surfaceLightCullMask });
    try {
      setVisualLayers(mesh, 2);
      colour.select(lights, scene, list);
      expect(colour.writesDirectionalColour).toBe(true);
      setVisualLayers(mesh, 0x80000000);
      colour.select(lights, scene, list);
      expect(colour.writesDirectionalColour).toBe(false);
      Object.assign(light.userData, surfaceLightUserData({ ...OWN, cullMask: 0x80000000 }));
      colour.select(lights, scene, list);
      expect(colour.writesDirectionalColour).toBe(true);
    } finally {
      setShadowPassHooks(previous);
    }
  });

  it('points each light from its target to itself', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 3, 4]);
    expect(
      onlyLight(scene)
        .direction.toArray()
        .map((value) => +value.toFixed(6))
    ).toEqual([0, 0.6, 0.8]);
  });

  it('reads the energy out of the three intensity', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    expect(onlyLight(scene).energy).toBeCloseTo(2);
  });

  it('carries the values the light declares', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    const { specular, size, cullMask, bakeMode, volumetricFogEnergy } = onlyLight(scene);
    expect({ specular, size, cullMask, bakeMode, volumetricFogEnergy }).toEqual({
      specular: 2,
      size: 0.25,
      cullMask: 6,
      bakeMode: 1,
      volumetricFogEnergy: 3,
    });
  });

  it("gives a light that declares nothing a DirectionalLight3D's defaults", () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0], null);
    const { specular, cullMask } = onlyLight(scene);
    expect({ specular, cullMask }).toEqual({ specular: 1, cullMask: 0xffffffff });
  });

  it('skips a Sky Only light', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0], { ...OWN, lightsSurfaces: false });
    expect(publishedSuns(scene)).toEqual([]);
  });

  it('skips a light under a hidden parent', () => {
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.visible = false;
    scene.add(parent);
    parent.add(sun(scene, [0, 1, 0]));
    expect(publishedSuns(scene)).toEqual([]);
  });

  it("skips a light the fitter drops past Godot's eighth", () => {
    const scene = new THREE.Scene();
    dropLight(sun(scene, [0, 1, 0]));
    expect(publishedSuns(scene)).toEqual([]);
  });

  it('counts a split sun once, as the light it splits', () => {
    const scene = new THREE.Scene();
    attachSplitSun(sun(scene, [0, 1, 0]));
    expect(publishedSuns(scene)).toHaveLength(1);
  });

  it('reads the lights again in a new render', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    publishedSuns(scene);
    sun(scene, [1, 0, 0]);
    expect(publishedSuns(scene)).toHaveLength(2);
  });

  it("reads the energy at the draw, after the render's exposure scales the intensity", () => {
    const scene = new THREE.Scene();
    const light = sun(scene, [0, 1, 0]);
    const [published] = publishedSuns(scene);
    light.intensity *= 0.5;
    expect(published!.energy).toBeCloseTo(1);
  });

  it('lists the suns in the pre-order the light pass walks', () => {
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    sun(scene, [0, 1, 0]);
    group.add(sun(scene, [1, 0, 0]));
    scene.updateMatrixWorld(true);
    const xs = publishedSuns(scene).map(({ direction }) => Math.abs(Math.round(direction.x)));
    expect(xs).toEqual([1, 0]);
  });

  it("stops at Godot's eighth drawn sun", () => {
    const scene = new THREE.Scene();
    for (let index = 0; index < 9; index++) sun(scene, [0, 1, 0], null);
    expect(publishedSuns(scene)).toHaveLength(8);
  });

  it('gives a sun without a fitted shadow no shadow', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    expect(onlyLight(scene).shadow).toBeUndefined();
  });

  it('refills the same shadow slots after a new fit and a declaration edit', () => {
    const scene = new THREE.Scene();
    const light = shadowedSun(scene);
    const { shadow } = attachSplitSun(light);
    const first = onlyLight(scene).shadow!;
    const previousEnds = first.splitEnds;
    const previousDepth = first.depthBiases;
    shadow._cascadeData[1]!.set(40, 0, 2, 0);
    shadow.zRanges.set(4, 8, 12, 16);
    shadow.depthBiases.set(1, 2, 3, 4);
    shadow.godotRangeBegins.set(2, 4, 6, 8);
    shadow.intensity = 0.6;
    Object.assign(light.userData, directionalShadowUserData({ ...SHADOW, transmittanceBias: 0.5 }));

    const next = onlyLight(scene).shadow!;

    expect(next).toBe(first);
    expect(next.splitEnds).toBe(previousEnds);
    expect(next.depthBiases).toBe(previousDepth);
    expect(next.opacity).toBe(0.6);
    expect(next.splitEnds[1]).toBe(40);
    expect(next.normalBiases[1]).toBe(2);
    expect(next.depthBiases).toEqual([1, 2, 3, 4]);
    expect(next.rangeBegins).toEqual([2, 4, 6, 8]);
    expect(next.zRanges).toEqual([4, 8, 12, 16]);
    expect(next.transmittanceBiases).toEqual([2, 4, 6, 8]);
  });

  it('keeps split values separate for two shadowed suns', () => {
    const scene = new THREE.Scene();
    attachSplitSun(shadowedSun(scene)).shadow.depthBiases.x = 3;
    attachSplitSun(shadowedSun(scene)).shadow.depthBiases.x = 7;

    const lights = publishedSuns(scene);

    expect(lights.map((light) => light.shadow?.depthBiases[0])).toEqual([3, 7]);
  });

  it('reads the soft shadow angle the light pass gated for the render, as the classic path does', () => {
    const scene = new THREE.Scene();
    const split = attachSplitSun(shadowedSun(scene));
    split.shadow.softShadowAngle = 0;
    expect(onlyLight(scene).shadow?.softShadowAngle).toBe(0);
  });

  it('gives a sun no fit has placed a fade whose ends ascend past any view depth', () => {
    const scene = new THREE.Scene();
    attachSplitSun(shadowedSun(scene)).shadow.fade = NO_SHADOW_FADE;
    const { from, to } = onlyLight(scene).shadow!.fade;
    expect(from).toBeLessThan(to);
    expect(from).toBeGreaterThan(1e20);
  });

  it('reads nothing for a scene no light pass has published', () => {
    expect(sceneSuns(new THREE.Scene())).toEqual([]);
  });
});

describe('sceneHoldsAtMostOneSun', () => {
  it('counts a hidden imported light before visibility filtering', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    const nested = new THREE.Group();
    nested.visible = false;
    nested.add(sun(scene, [1, 0, 0], null));
    scene.add(nested);
    expect(publishedSuns(scene)).toHaveLength(1);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(false);
    nested.visible = true;
    expect(publishedSuns(scene)).toHaveLength(2);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(false);
  });

  it('tracks additions and removals without counting other lights or shadow splits', () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.PointLight(), new THREE.SpotLight());
    publishedSuns(scene);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(true);
    attachSplitSun(shadowedSun(scene));
    publishedSuns(scene);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(true);
    const second = sun(scene, [0, 1, 0]);
    dropLight(second);
    publishedSuns(scene);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(false);
    scene.remove(second);
    publishedSuns(scene);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(true);
  });

  it('has no bound before a light pass or after it stops', () => {
    const scene = new THREE.Scene();
    expect(sceneHoldsAtMostOneSun(scene)).toBe(false);
    publishedSuns(scene);
    releaseSceneSuns(scene);
    expect(sceneHoldsAtMostOneSun(scene)).toBe(false);
  });
});

describe('releaseSceneSuns', () => {
  it('leaves the scene no suns after its light pass stops', () => {
    const scene = new THREE.Scene();
    sun(scene, [0, 1, 0]);
    publishSceneSuns(scene, sceneLights(scene));
    releaseSceneSuns(scene);
    expect(sceneSuns(scene)).toEqual([]);
  });
});

describe('renderedSuns', () => {
  /** A scene whose light pass published one sun at `x`. */
  function litScene(x: number): THREE.Scene {
    const scene = new THREE.Scene();
    sun(scene, [x, 1, 0]);
    publishSceneSuns(scene, sceneLights(scene));
    return scene;
  }

  it('reads the suns of the innermost render under way, then the outer one again', () => {
    const [outer, inner] = [litScene(1), litScene(-1)];
    beginSunRender(outer);
    beginSunRender(inner);
    const innerSuns = renderedSuns();
    endSunRender(inner);
    const outerSuns = renderedSuns();
    endSunRender(outer);
    expect([innerSuns, outerSuns]).toEqual([sceneSuns(inner), sceneSuns(outer)]);
  });

  it('reads no sun after a render that threw before its end, once the scene renders again (error case)', () => {
    const [scene, inner] = [litScene(1), litScene(-1)];
    beginSunRender(scene);
    beginSunRender(inner);
    beginSunRender(scene);
    endSunRender(scene);
    expect(renderedSuns()).toEqual([]);
  });

  it('reads no sun outside a render (edge case)', () => {
    expect(renderedSuns()).toEqual([]);
  });
});

describe('surfaceLightEnergy', () => {
  /** The energy read back from a light that declares `lightEnergy`. */
  function energyOf(lightEnergy?: number) {
    const light = new THREE.PointLight(0xffffff, 5);
    Object.assign(light.userData, surfaceLightUserData({ ...OWN, lightEnergy }));
    return surfaceLightEnergy(light);
  }

  it.each([-2, 0])('reads a declared light_energy of %d', (energy) => {
    expect(energyOf(energy)).toBe(energy);
  });

  it('is undefined for a light that declares none (edge case)', () => {
    expect(energyOf()).toBeUndefined();
  });

  it('is undefined for a light that declares nothing at all (error case)', () => {
    expect(surfaceLightEnergy(new THREE.PointLight(0xffffff, 5))).toBeUndefined();
  });
});
