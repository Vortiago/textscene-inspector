import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_3D_DEFAULTS, SPOT_LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { lightSizeUserData } from '../../shaders/shadows/lightSize.js';
import { lightSpecularUserData } from '../lightSpecular/lightSpecular.js';
import { positionalShadowUserData } from '../../shaders/shadows/positional/declaration.js';
import { AtlasSpotShadow } from '../../shaders/shadows/positional/atlasSpotShadow.js';
import { AtlasOmniShadow } from '../../shaders/shadows/positional/atlasOmniShadow.js';
import { holdPositionalShadowAtlas } from '../../shaders/shadows/positional/shadowAtlasTarget.js';
import { sceneLights } from '../../shaders/shadows/directional/lightLists.js';
import { PAIRED_SOFT_SHADOWS } from '../../shaders/spatial/positionalLights.js';
import {
  publishScenePositionalLights,
  releaseScenePositionalLights,
  sceneFitsClusterMasks,
  sceneHeldLights,
  sceneLightPairs,
  sceneLightsBefore,
  scenePositionalLights,
  sortLightPairs,
} from './positionalSurfaceLights.js';
import { surfaceLightUserData } from './surfaceLight.js';
import { areaLightUserData } from '../areaLight/areaLightFalloff.js';
import { DEFAULT_SHADOW_QUALITY } from '../../godot/rendering/lights/softShadowKernel.js';

holdPositionalShadowAtlas({}, 4096);

const SLOT = { x: 0, y: 0, size: 1024, paraboloidStep: null };

/** A light that declares a shadow with no bias, and has its slot in the atlas. */
function slottedShadowLight(light: THREE.PointLight | THREE.SpotLight): THREE.Light {
  light.castShadow = true;
  Object.assign(
    light.userData,
    positionalShadowUserData({ normalBias: 1, qualityRadius: DEFAULT_SHADOW_QUALITY.radius })
  );
  return light;
}

function rowsOf(...lights: THREE.Light[]) {
  const scene = new THREE.Scene();
  publishScenePositionalLights(
    scene,
    lights.map((light) => ({ light, isVisible: true, isVisibleInTree: true }))
  );
  return scenePositionalLights(scene);
}

describe('scenePositionalLights', () => {
  it('reads the omni and spot lights the light pass published, and no other kind', () => {
    const rows = rowsOf(new THREE.PointLight(), new THREE.SpotLight(), new THREE.DirectionalLight());

    expect(rows.map((row) => row.isSpot)).toEqual([false, true]);
  });

  it('reads an AreaLight3D as an area light, with its rectangle and its falloff', () => {
    const light = new THREE.RectAreaLight(0xffffff, 1, 2, 0.5);
    Object.assign(light.userData, areaLightUserData({ range: 6, attenuation: 2, specular: 0.75 }));

    const [row] = rowsOf(light);
    expect([row!.area?.size.toArray(), row!.range, row!.attenuation, row!.specular]).toEqual([
      [2, 0.5],
      6,
      2,
      0.75,
    ]);
  });

  it('leaves out a rect area light with no falloff, such as a GLB light (edge case)', () => {
    expect(rowsOf(new THREE.RectAreaLight())).toEqual([]);
  });

  it.each([
    ['in the tree', false],
    ["by the camera's cull mask alone", true],
  ])('leaves out a light hidden %s', (_reason, isVisibleInTree) => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [
      { light: new THREE.PointLight(), isVisible: false, isVisibleInTree },
    ]);

    expect(sceneLightPairs(scene).rows).toEqual([]);
  });

  it('halves the declared specular amount, which holds twice light_specular', () => {
    const light = new THREE.PointLight();
    Object.assign(light.userData, lightSpecularUserData(3));

    expect(rowsOf(light)[0]!.specular).toBe(1.5);
  });

  it('reads the declared light_energy beside the energy the intensity holds', () => {
    const light = new THREE.PointLight(0xffffff, 0);
    Object.assign(
      light.userData,
      surfaceLightUserData({ cullMask: 1, lightsSurfaces: true, lightEnergy: 3 })
    );
    const [row] = rowsOf(light);

    expect([row!.energy, row!.lightEnergy]).toEqual([0, 3]);
  });

  it('gives a light with no specular declaration the Light3D default', () => {
    expect(rowsOf(new THREE.PointLight())[0]!.specular).toBe(LIGHT_3D_DEFAULTS.specular);
  });

  it('gives a spot shadow with no bias the SpotLight3D default', () => {
    const light = new THREE.SpotLight();
    const shadow = new AtlasSpotShadow();
    shadow.place(SLOT);
    light.shadow = shadow;

    expect(rowsOf(slottedShadowLight(light))[0]!.shadow?.bias).toBe(SPOT_LIGHT_3D_DEFAULTS.shadowBias);
  });

  it('gives an omni shadow with no bias the Light3D default', () => {
    const light = new THREE.PointLight();
    const shadow = new AtlasOmniShadow();
    shadow.slot = { ...SLOT, size: 512 };
    light.shadow = shadow;

    expect(rowsOf(slottedShadowLight(light))[0]!.shadow?.bias).toBe(LIGHT_3D_DEFAULTS.shadowBias);
  });

  it('gives no shadow to a casting light without a slot in this render (edge case)', () => {
    const light = new THREE.SpotLight();
    light.shadow = new AtlasSpotShadow();

    expect(rowsOf(slottedShadowLight(light))[0]!.shadow).toBeUndefined();
  });
});

describe('sceneFitsClusterMasks', () => {
  it('requires a published list, including for an empty scene', () => {
    const scene = new THREE.Scene();
    expect(sceneFitsClusterMasks(scene, 0, 0)).toBe(false);
    publishScenePositionalLights(scene, []);
    expect(sceneFitsClusterMasks(scene, 0, 0)).toBe(true);
    releaseScenePositionalLights(scene);
    expect(sceneFitsClusterMasks(scene, 0, 0)).toBe(false);
  });

  it.each([THREE.PointLight, THREE.SpotLight, THREE.RectAreaLight])(
    'counts hidden rows before and after adding one more %s',
    (ExtraLight) => {
      const scene = new THREE.Scene();
      const lights = Array.from({ length: 32 }, () => [new THREE.PointLight(), new THREE.SpotLight()]).flat();
      const publish = (extra: THREE.Light[] = []) => {
        publishScenePositionalLights(
          scene,
          [...lights, ...extra].map((light) => ({ light, isVisible: false, isVisibleInTree: false }))
        );
      };
      publish();
      expect(scenePositionalLights(scene)).toHaveLength(0);
      expect(sceneFitsClusterMasks(scene, 32, 32)).toBe(true);
      expect(sceneFitsClusterMasks(scene, 33, 32)).toBe(false);
      expect(sceneFitsClusterMasks(scene, 32, 33)).toBe(false);
      publish([new ExtraLight()]);
      expect(sceneFitsClusterMasks(scene, 0, 0)).toBe(false);
      publish();
      expect(sceneFitsClusterMasks(scene, 32, 32)).toBe(true);
    }
  );
});

describe('sceneHeldLights', () => {
  it('names the omni and spot lights of the scene', () => {
    const scene = new THREE.Scene();
    const heldWith = (...lights: THREE.Light[]) => {
      publishScenePositionalLights(
        scene,
        lights.map((light) => ({ light, isVisible: true, isVisibleInTree: true }))
      );
      return { ...sceneHeldLights(scene) };
    };

    expect(heldWith(new THREE.PointLight())).toEqual({ omni: true, spot: false });
    expect(heldWith(new THREE.SpotLight())).toEqual({ omni: false, spot: true });
    expect(heldWith(new THREE.DirectionalLight())).toEqual({ omni: false, spot: false });
  });

  it('counts a hidden light, so showing it compiles no program (edge case)', () => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [
      { light: new THREE.PointLight(), isVisible: false, isVisibleInTree: false },
    ]);

    expect(sceneHeldLights(scene)).toEqual({ omni: true, spot: false });
  });

  it('only confirms both types are absent after the scene publishes its lights', () => {
    const scene = new THREE.Scene();
    expect(sceneHeldLights(scene)).toBeUndefined();
    publishScenePositionalLights(scene, []);
    expect(sceneHeldLights(scene)).toEqual({ omni: false, spot: false });
    releaseScenePositionalLights(scene);
    expect(sceneHeldLights(scene)).toBeUndefined();
  });
});

describe('sceneLightsBefore', () => {
  /** A scene of `count` lamps in a row, with `object` after the first `before` of them. */
  function sceneOfLamps(count: number, before: number) {
    const scene = new THREE.Scene();
    const object = new THREE.Mesh();
    const lamps = Array.from({ length: count }, (_, index) => {
      const lamp = new THREE.PointLight(0xffffff, 1, 5);
      lamp.position.x = index;
      return lamp;
    });
    scene.add(...lamps.slice(0, before), object, ...lamps.slice(before));
    return { scene, object };
  }

  /** What a draw of `object` reads in the next render of `scene`. */
  function drawnIn(scene: THREE.Scene, object: THREE.Object3D) {
    scene.updateMatrixWorld(true);
    publishScenePositionalLights(scene, sceneLights(scene));
    const rows = scenePositionalLights(scene);
    return { before: sceneLightsBefore(scene, object), ranks: rows.map((row) => row.pairingRank) };
  }

  it('counts the lamps before the object, and ranks every lamp', () => {
    const { scene, object } = sceneOfLamps(9, 4);
    const { before, ranks } = drawnIn(scene, object);

    expect(before).toBe(4);
    expect([...ranks].sort((a, b) => a! - b!)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('counts again once the object moves past a lamp that keeps its place among the lamps', () => {
    const { scene, object } = sceneOfLamps(9, 4);
    drawnIn(scene, object);
    scene.children.splice(4, 1);
    scene.children.splice(5, 0, object);

    expect(drawnIn(scene, object).before).toBe(5);
  });

  it('ranks no lamp while an object takes them all (edge case)', () => {
    const { scene, object } = sceneOfLamps(8, 4);
    const { before, ranks } = drawnIn(scene, object);

    expect(before).toBe(0);
    expect(ranks).toEqual(Array.from({ length: 8 }, () => undefined));
  });
});

describe('releaseScenePositionalLights', () => {
  it('clears the lights of a scene whose light pass stops', () => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [
      { light: new THREE.PointLight(), isVisible: true, isVisibleInTree: true },
    ]);

    releaseScenePositionalLights(scene);

    expect(sceneLightPairs(scene).rows).toEqual([]);
  });
});

describe('sceneLightPairs', () => {
  it('shares rows within a render and snapshots edits on the next pass', () => {
    const scene = new THREE.Scene();
    const light = new THREE.PointLight();
    const publish = () =>
      publishScenePositionalLights(scene, [{ light, isVisible: true, isVisibleInTree: true }]);
    publish();
    const opening = sceneLightPairs(scene).rows;
    expect(scenePositionalLights(scene)).toBe(opening);
    expect(sceneLightPairs(scene).rows).toBe(opening);
    light.matrixWorld.makeTranslation(1, 2, 3);
    publish();
    const edited = scenePositionalLights(scene);
    expect(sceneLightPairs(scene).rows).toBe(edited);
    expect(edited).not.toBe(opening);
    expect(edited[0]!.transform.elements[12]).toBe(1);
    expect(opening[0]!.transform.elements[12]).toBe(0);
  });

  it('follows edits on the next light pass and clears on release', () => {
    const scene = new THREE.Scene();
    const light = new THREE.PointLight(0xffffff, 1, 2);
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const publish = () =>
      publishScenePositionalLights(scene, [{ light, isVisible: true, isVisibleInTree: true }]);
    const paired = () => (sceneLightPairs(scene).flagsForBox(box, 1) & PAIRED_SOFT_SHADOWS) !== 0;
    publish();
    expect(paired()).toBe(false);
    Object.assign(light.userData, lightSizeUserData(0.3));
    publish();
    expect(paired()).toBe(true);
    light.matrixWorld.makeTranslation(10, 0, 0);
    publish();
    expect(paired()).toBe(false);
    releaseScenePositionalLights(scene);
    expect(sceneLightPairs(scene).hasLayer(1)).toBe(false);
  });

  it('keeps concurrent scenes independent, including before publication', () => {
    const active = new THREE.Scene();
    const light = new THREE.PointLight();
    Object.assign(light.userData, lightSizeUserData(0.2));
    publishScenePositionalLights(active, [{ light, isVisible: true, isVisibleInTree: true }]);
    expect(sceneLightPairs(active).hasLayer(1)).toBe(true);
    expect(sceneLightPairs(new THREE.Scene()).hasLayer(1)).toBe(false);
    expect(sceneLightPairs(active).hasLayer(1)).toBe(true);
  });
});

describe('sortLightPairs', () => {
  it('pairs the rows the first draw then reads, so one render builds them once', () => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [
      { light: new THREE.SpotLight(), isVisible: true, isVisibleInTree: true },
    ]);

    const [sorted] = sortLightPairs(scene).rows;

    expect(scenePositionalLights(scene)[0]).toBe(sorted);
  });

  it('leaves the shadow slot to the first draw, as the shadow pass places it after the sort', () => {
    const scene = new THREE.Scene();
    const light = new THREE.SpotLight();
    const shadow = new AtlasSpotShadow();
    light.shadow = shadow;
    publishScenePositionalLights(scene, [
      { light: slottedShadowLight(light), isVisible: true, isVisibleInTree: true },
    ]);
    sortLightPairs(scene);
    shadow.slot = SLOT;

    expect(scenePositionalLights(scene)[0]!.shadow).toBeDefined();
    expect(sceneLightPairs(scene).hasShadow).toBe(true);
  });

  it('pairs the lights of a later publish, and none after a release (edge case)', () => {
    const scene = new THREE.Scene();
    const published = [{ light: new THREE.SpotLight(), isVisible: true, isVisibleInTree: true }];
    publishScenePositionalLights(scene, published);
    sortLightPairs(scene);
    publishScenePositionalLights(scene, [...published, ...published]);
    expect(sortLightPairs(scene).rows).toHaveLength(2);

    releaseScenePositionalLights(scene);

    expect(sortLightPairs(scene).rows).toEqual([]);
  });
});
