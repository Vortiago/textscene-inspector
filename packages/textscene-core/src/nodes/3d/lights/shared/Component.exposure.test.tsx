/**
 * Each Light3D holds its authored energy, and a render of its world scales it by the exposure
 * factor, as Godot multiplies a light's energy by the factor when it fills the light buffer for a
 * render (`light_storage.cpp:656-658`, `:884-886`).
 */

import { describe, expect, it } from 'vitest';
import { decodeCameraAttributes } from '../../../../resources/cameraattributes/decode';
import { withProject } from '../../../../r3f/testing/ProjectFixture';
import { FogLightRows, FOG_LIGHT_TEXELS, FogLightTexel } from '../../../../r3f/fog/fogLights';
import { texelOfRow } from '../../../../r3f/rowTexture/rowTexture.testkit';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createPortal } from '@react-three/fiber';
import { DirectionalLight3D } from '../directionallight3d/Component';
import { OmniLight3D } from '../omnilight3d/Component';
import { SpotLight3D } from '../spotlight3d/Component';
import { AreaLight3D } from '../arealight3d/Component';
import { LIGHT_INTENSITY_SCALE } from '../../../../r3f/lightConstants';
import { WorldEnvironmentScope } from '../../../../r3f/environment/WorldEnvironmentScope';
import {
  usePublishCameraAttributes,
  type CameraAttributesResolution,
} from '../../../../r3f/environment/worldExposure';
import type { TscnNode } from '../../../../parser/types';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { fireSceneRender, fireSceneRenderEnd } from '../../../../r3f/testing/fireSceneRender';
import { LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';

function node(type: string, properties: Record<string, unknown>): TscnNode {
  const base = {
    name: type,
    layers: 1,
    light_color: 'Color(1, 1, 1, 1)',
    light_energy: 1,
    light_bake_mode: LIGHT_3D_DEFAULTS.bakeMode,
    shadow_enabled: false,
  };
  return {
    rawProperties: {},
    name: type,
    type,
    children: [],
    properties: { ...base, ...properties } as TscnNode['properties'],
  };
}

const directional = (properties: Record<string, unknown> = {}) => node('DirectionalLight3D', properties);
const omni = (properties: Record<string, unknown> = {}) =>
  node('OmniLight3D', { omni_range: 5, omni_attenuation: 2, ...properties });
const spot = (properties: Record<string, unknown> = {}) =>
  node('SpotLight3D', {
    spot_range: 10,
    spot_angle: 30,
    spot_attenuation: 1,
    spot_angle_attenuation: 1,
    ...properties,
  });
const area = (properties: Record<string, unknown> = {}) =>
  node('AreaLight3D', {
    area_range: 5,
    area_attenuation: 1,
    area_size: { x: 1, y: 1 },
    area_normalize_energy: false,
    light_size: 0.5,
    ...properties,
  });

function Exposure({ multiplier, physical }: { multiplier: number; physical?: boolean }) {
  const resolution: CameraAttributesResolution = {
    status: 'resolved',
    attributes: decodeCameraAttributes(
      'CameraAttributesPractical',
      { exposure_multiplier: String(multiplier) },
      physical
    ),
  };
  usePublishCameraAttributes(resolution);
  return null;
}

function inWorld(multiplier: number | null, children: ReactNode) {
  return (
    <WorldEnvironmentScope world="subViewport">
      {multiplier !== null && <Exposure multiplier={multiplier} />}
      {children}
    </WorldEnvironmentScope>
  );
}

const CAMERA = new THREE.PerspectiveCamera();

/** What the light of `type` holds outside a render, and in a render of its world. */
async function intensitiesOf(type: string, multiplier: number | null, element: ReactNode) {
  const renderer = await ReactThreeTestRenderer.create(inWorld(multiplier, element));
  const scene = renderer.scene.instance as THREE.Scene;
  const light = instanceAs<THREE.Light>(renderer.scene.findByType(type));
  const held = light.intensity;
  fireSceneRender(scene, CAMERA);
  const drawn = light.intensity;
  fireSceneRenderEnd(scene, CAMERA);
  return { held, drawn };
}

/** Expects `light` to hold `energy` and to draw at `energy` times `factor`. */
function expectExposed(light: { held: number; drawn: number }, energy: number, factor: number) {
  expect(light.held).toBeCloseTo(energy * LIGHT_INTENSITY_SCALE, 10);
  expect(light.drawn).toBeCloseTo(energy * LIGHT_INTENSITY_SCALE * factor, 10);
}

describe('Light3D energy under an exposure', () => {
  it('holds the energy of a DirectionalLight3D, and draws it at the exposure', async () => {
    const lightNode = directional({ light_energy: 0.5 });
    expectExposed(
      await intensitiesOf('DirectionalLight', 2, <DirectionalLight3D node={lightNode} />),
      0.5,
      2
    );
  });

  it('holds the energy of an OmniLight3D, and draws it at the exposure', async () => {
    const lightNode = omni({ light_energy: 1.5 });
    expectExposed(await intensitiesOf('PointLight', 3, <OmniLight3D node={lightNode} />), 1.5, 3);
  });

  it('holds the energy of a SpotLight3D, and draws it at the exposure', async () => {
    const lightNode = spot({ light_energy: 2 });
    expectExposed(await intensitiesOf('SpotLight', 0.25, <SpotLight3D node={lightNode} />), 2, 0.25);
  });

  it('holds the energy of an AreaLight3D, and draws it at the exposure', async () => {
    const lightNode = area({ light_energy: 1 });
    expectExposed(await intensitiesOf('RectAreaLight', 4, <AreaLight3D node={lightNode} />), 1, 4);
  });

  it('keeps a negative light subtracting', async () => {
    const lightNode = omni({ light_energy: 1, light_negative: true });
    expectExposed(await intensitiesOf('PointLight', 2, <OmniLight3D node={lightNode} />), -1, 2);
  });

  it('keeps a negative energy on a light that is not negative subtracting', async () => {
    const lightNode = omni({ light_energy: -1, light_negative: false });
    expectExposed(await intensitiesOf('PointLight', 2, <OmniLight3D node={lightNode} />), -1, 2);
  });

  it('draws no light under an exposure of 0, and holds its energy (edge case)', async () => {
    const lightNode = omni();
    expectExposed(await intensitiesOf('PointLight', 0, <OmniLight3D node={lightNode} />), 1, 0);
  });

  it('leaves a Sky Only light at zero intensity', async () => {
    const lightNode = directional({ sky_mode: 2 });
    expectExposed(await intensitiesOf('DirectionalLight', 8, <DirectionalLight3D node={lightNode} />), 0, 8);
  });

  it('draws a light at its energy in a world with no CameraAttributes', async () => {
    const lightNode = omni({ light_energy: 2 });
    expectExposed(await intensitiesOf('PointLight', null, <OmniLight3D node={lightNode} />), 2, 1);
  });

  it('draws a light at the exposure of the world it is in', async () => {
    const subScene = new THREE.Scene();
    const inner = createPortal(
      <WorldEnvironmentScope world="subViewport">
        <OmniLight3D node={omni()} />
      </WorldEnvironmentScope>,
      subScene
    );
    const renderer = await ReactThreeTestRenderer.create(inWorld(2, inner));
    const light = subScene.getObjectByProperty('isPointLight', true) as THREE.PointLight;
    fireSceneRender(subScene, CAMERA);
    expect(light.intensity).toBeCloseTo(LIGHT_INTENSITY_SCALE, 10);
    await renderer.unmount();
  });
});

const Project = withProject('[rendering]\nlights_and_shadows/use_physical_light_units=true\n');

it.each([true, false])(
  'converts area lumens before rectangle normalization (%s) and exposure',
  async (normalize) => {
    const panel = area({
      area_size: { x: 2, y: 3 },
      area_normalize_energy: normalize,
      light_energy: 2,
      light_intensity: 12000,
      light_temperature: 3000,
    });
    const renderer = await ReactThreeTestRenderer.create(
      <Project>{inWorld(0.25, <AreaLight3D node={panel} />)}</Project>
    );
    const scene = renderer.scene.instance as THREE.Scene;
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    const intensity = (2 * 12000) / (2 * Math.PI) / (normalize ? 6 : 1);
    expect(light.intensity).toBe(intensity);
    expect(light.color.g).toBeCloseTo(
      new THREE.Color().setRGB(0, 0.7202296257, 0, THREE.SRGBColorSpace).g,
      6
    );
    fireSceneRender(scene, CAMERA);
    expect(light.intensity).toBe(intensity * 0.25);
    fireSceneRenderEnd(scene, CAMERA);
    await renderer.unmount();
  }
);

it('scatters physical sunlight at normalized camera exposure once in the volumetric fog buffer', async () => {
  const renderer = await ReactThreeTestRenderer.create(
    <Project>
      <WorldEnvironmentScope world="subViewport">
        <Exposure multiplier={2} physical />
        <DirectionalLight3D
          node={directional({ light_energy: 0.75, light_intensity: 40000, light_volumetric_fog_energy: 0.5 })}
        />
      </WorldEnvironmentScope>
    </Project>
  );
  const scene = renderer.scene.instance as THREE.Scene;
  const light = instanceAs<THREE.DirectionalLight>(renderer.scene.findByType('DirectionalLight'));
  const rows = new FogLightRows();
  fireSceneRender(scene, CAMERA);
  rows.pack([light], CAMERA);
  const color = texelOfRow(FOG_LIGHT_TEXELS)(rows, 0, FogLightTexel.COLOR);
  expect(color[0]).toBeCloseTo(light.color.r * 40000 * 0.75 * (200 / 3072007) * 0.5, 6);
  fireSceneRenderEnd(scene, CAMERA);
  expect(light.intensity).toBe(30000);
  await renderer.unmount();
});
