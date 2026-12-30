/** The fog uniforms one render writes, and the clear after it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { VOLUMETRIC_FOG_DEFAULTS } from '../../godot/rendering/environment/volumetricFog';
import { environmentSettingsOf } from '../../resources/environment/testing/environmentSettings';
import { skyLightUserData } from '../sky/skyLight';
import { setCameraCullMask, setVisualLayers } from '../visualLayers';
import { captureFog, finishFog, prepareFog, type FogSettings } from './fogFrame';
import type { VolumetricFogPass } from './volumetricFogPass';
import { fogUniforms } from './fogUniforms';

const renderer = {} as THREE.WebGLRenderer;

function volumePass(): VolumetricFogPass {
  return { prepare: vi.fn(() => 16) } as unknown as VolumetricFogPass;
}

function settings(properties: Record<string, string>): FogSettings {
  const environment = environmentSettingsOf(properties);
  return {
    depth: environment.fog,
    volumetric: environment.volumetricFog,
    project: VOLUMETRIC_FOG_DEFAULTS,
  };
}

const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);

const NO_OBJECTS = { lights: [], casters: [], volumes: [], exposure: 1 };

function sun(intensity: number): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight(0xffffff, intensity);
  light.position.set(0, 1, 0);
  const scene = new THREE.Scene();
  scene.add(light, light.target);
  scene.updateMatrixWorld();
  return light;
}

afterEach(finishFog);

describe('prepareFog', () => {
  it("writes the depth fog's colour times its energy, and its terms", () => {
    prepareFog(
      renderer,
      new THREE.Scene(),
      camera,
      settings({
        fog_enabled: 'true',
        fog_light_color: 'Color(1, 1, 1, 1)',
        fog_light_energy: '2',
        fog_density: '0.3',
      }),
      volumePass(),
      NO_OBJECTS
    );

    expect(Array.from(fogUniforms.depthColor)).toEqual([2, 2, 2, 1]);
    expect(fogUniforms.depthShape[0]).toBeCloseTo(0.3, 6);
  });

  it('ends a depth fog with no end at the camera’s far plane', () => {
    prepareFog(
      renderer,
      new THREE.Scene(),
      camera,
      settings({ fog_enabled: 'true', fog_mode: '1', fog_depth_end: '0' }),
      volumePass(),
      NO_OBJECTS
    );

    expect(fogUniforms.depthShape[2]).toBe(400);
  });

  it('writes each sun for the surfaces and for the sky apart', () => {
    const lightOnly = sun(2);
    lightOnly.userData = skyLightUserData({ drawsInSky: false, energy: 2 / Math.PI, size: 0 });
    prepareFog(renderer, new THREE.Scene(), camera, settings({ fog_enabled: 'true' }), volumePass(), {
      lights: [sun(Math.PI), lightOnly],
      casters: [],
      volumes: [],
      exposure: 1,
    });

    expect(fogUniforms.sunDirections[1]).toBe(1);
    expect(fogUniforms.sunSurfaceColors[0]).toBeCloseTo(Math.PI, 5);
    expect(fogUniforms.sunSkyColors[3]).toBe(1);
    expect(fogUniforms.sunSurfaceColors[4]).toBeCloseTo(2, 5);
    expect(fogUniforms.sunSkyColors[7]).toBe(0);
  });

  it('writes the suns on the camera mask, however many off it come first', () => {
    const hidden = Array.from({ length: 8 }, () => sun(1));
    for (const light of hidden) setVisualLayers(light, 2);
    const view = camera.clone();
    setCameraCullMask(view, 1);
    prepareFog(renderer, new THREE.Scene(), view, settings({ fog_enabled: 'true' }), volumePass(), {
      ...NO_OBJECTS,
      lights: [...hidden, sun(3)],
    });
    expect([fogUniforms.sunSurfaceColors[0], fogUniforms.sunSurfaceColors[4]]).toEqual([3, 0]);
  });

  it("writes the sky's sun at the exposure of the render, as the surfaces' light already is (sky.cpp:1086)", () => {
    const skySun = sun(Math.PI);
    skySun.userData = skyLightUserData({ drawsInSky: true, energy: 0.5, size: 0 });
    prepareFog(renderer, new THREE.Scene(), camera, settings({ fog_enabled: 'true' }), volumePass(), {
      lights: [skySun],
      casters: [],
      volumes: [],
      exposure: 4,
    });

    expect(fogUniforms.sunSkyColors[0]).toBeCloseTo(0.5 * Math.PI * 4, 5);
  });

  it("writes the sky's sun of a light that declares none, such as a GLB light, at the exposure once", () => {
    const exposedIntensity = Math.PI * 4;
    prepareFog(renderer, new THREE.Scene(), camera, settings({ fog_enabled: 'true' }), volumePass(), {
      lights: [sun(exposedIntensity)],
      casters: [],
      volumes: [],
      exposure: 4,
    });

    expect(fogUniforms.sunSkyColors[0]).toBeCloseTo(exposedIntensity, 5);
  });

  it('prepares the volume only for a volumetric fog, and answers the frames that still redraw it', () => {
    const depthOnly = volumePass();
    expect(
      prepareFog(
        renderer,
        new THREE.Scene(),
        camera,
        settings({ fog_enabled: 'true' }),
        depthOnly,
        NO_OBJECTS
      )
    ).toBe(0);
    const volumetric = volumePass();
    expect(
      prepareFog(
        renderer,
        new THREE.Scene(),
        camera,
        settings({ volumetric_fog_enabled: 'true' }),
        volumetric,
        NO_OBJECTS
      )
    ).toBe(16);

    expect(depthOnly.prepare).not.toHaveBeenCalled();
    expect(volumetric.prepare).toHaveBeenCalledOnce();
  });
});

describe('finishFog', () => {
  it('leaves the next render without fog', () => {
    prepareFog(
      renderer,
      new THREE.Scene(),
      camera,
      settings({ fog_enabled: 'true' }),
      volumePass(),
      NO_OBJECTS
    );
    fogUniforms.volumeLookup[0] = 1;

    finishFog();

    expect(fogUniforms.depthColor[3]).toBe(0);
    expect(fogUniforms.volumeLookup[0]).toBe(0);
  });
});

describe('captureFog', () => {
  const foggy = () => settings({ fog_enabled: 'true', volumetric_fog_enabled: 'true' });

  it("keeps an exterior capture's depth fog and drops its volumetric fog", () => {
    const fog = captureFog(foggy(), false);

    expect([fog.depth, fog.volumetric]).toEqual([foggy().depth, null]);
    expect(fog.depth).not.toBeNull();
  });

  it('drops both fogs from an interior capture, which draws without the environment', () => {
    const fog = captureFog(foggy(), true);

    expect([fog.depth, fog.volumetric]).toEqual([null, null]);
  });
});
