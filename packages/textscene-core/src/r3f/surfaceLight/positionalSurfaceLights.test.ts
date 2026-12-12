import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_3D_DEFAULTS, SPOT_LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { lightSpecularUserData } from '../lightSpecular/lightSpecular.js';
import { positionalShadowUserData } from '../../shaders/shadows/positional/declaration.js';
import { AtlasSpotShadow } from '../../shaders/shadows/positional/atlasSpotShadow.js';
import { AtlasOmniShadow } from '../../shaders/shadows/positional/atlasOmniShadow.js';
import { holdPositionalShadowAtlas } from '../../shaders/shadows/positional/shadowAtlasTarget.js';
import {
  publishScenePositionalLights,
  releaseScenePositionalLights,
  scenePositionalLights,
} from './positionalSurfaceLights.js';
import { areaLightUserData } from '../areaLight/areaLightFalloff.js';

holdPositionalShadowAtlas({}, 4096);

const SLOT = { x: 0, y: 0, size: 1024, paraboloidStep: null };

/** A light that declares a shadow with no bias, and has its slot in the atlas. */
function slottedShadowLight(light: THREE.PointLight | THREE.SpotLight): THREE.Light {
  light.castShadow = true;
  Object.assign(light.userData, positionalShadowUserData({ normalBias: 1, softShadowRadius: 1 }));
  return light;
}

function rowsOf(...lights: THREE.Light[]) {
  const scene = new THREE.Scene();
  publishScenePositionalLights(
    scene,
    lights.map((light) => ({ light, isVisible: true }))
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

  it('leaves out a light the light pass found hidden', () => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [{ light: new THREE.PointLight(), isVisible: false }]);

    expect(scenePositionalLights(scene)).toEqual([]);
  });

  it('halves the declared specular amount, which holds twice light_specular', () => {
    const light = new THREE.PointLight();
    Object.assign(light.userData, lightSpecularUserData(3));

    expect(rowsOf(light)[0]!.specular).toBe(1.5);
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

describe('releaseScenePositionalLights', () => {
  it('clears the lights of a scene whose light pass stops', () => {
    const scene = new THREE.Scene();
    publishScenePositionalLights(scene, [{ light: new THREE.PointLight(), isVisible: true }]);

    releaseScenePositionalLights(scene);

    expect(scenePositionalLights(scene)).toEqual([]);
  });
});
