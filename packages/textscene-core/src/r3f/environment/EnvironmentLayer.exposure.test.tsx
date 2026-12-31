/**
 * Godot scales a colour background by the exposure in sRGB, before it converts the colour to linear
 * (`render_forward_clustered.cpp:1988-2011`). It scales no flat ambient (`render_scene_data_rd.cpp:174-190`).
 * A marker stands in for the fog, whose own tests draw it.
 */
import { describe, expect, it, vi } from 'vitest';
import { PRACTICAL_DOF_DEFAULTS } from '../../godot/rendering/environment/depthOfField';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { EnvironmentLayer } from './EnvironmentLayer';
import { WorldExposureScope, usePublishCameraAttributes } from './worldExposure';
import { drawAtExposure } from '../exposure/sceneExposure';
import { fireSceneRender } from '../testing/fireSceneRender';
import { environmentSettingsOf } from '../../resources/environment/testing/environmentSettings';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { textureTexel } from '../testing/backgroundTexel';
import { LIGHT_INTENSITY_SCALE } from '../lightConstants';
import { sRGBToLinearRGB } from '../../utils/colorSpace';
import { shownAmbientLights } from '../testing/ambientLights';
import { godotEnergyOfIntensity } from '../../nodes/3d/lights/shared/lightStrength';
import { skyLightUserData } from '../sky/skyLight';
import { setCameraCullMask, visualLayersUserData } from '../visualLayers';
import { drawAsProbeCapture } from '../testing/worldRenders';

vi.mock('../fog/FogLayer', () => ({ FogLayer: () => <group name="FogLayer" /> }));

const fogSky = vi.hoisted(() => ({ drawIn: vi.fn(), setClearColor: vi.fn(), setLights: vi.fn() }));
vi.mock('../sky/skyTranspiler', () => ({
  useSkyTranslator: () => ({
    transpiler: {
      buildFogOnlySky: () => ({
        background: { drawIn: fogSky.drawIn, setLights: fogSky.setLights, dispose: () => {} },
        setClearColor: fogSky.setClearColor,
      }),
    },
    isReady: true,
    loadFailure: null,
  }),
}));

function Exposure({ multiplier }: { multiplier: number }) {
  usePublishCameraAttributes({
    status: 'resolved',
    attributes: {
      frustum: null,
      exposureNormalization: 1,
      exposureMultiplier: multiplier,
      autoExposure: null,
      dofBlur: PRACTICAL_DOF_DEFAULTS,
    },
  });
  return null;
}

function layer(properties: Record<string, string>, multiplier: number | null) {
  return (
    <ViewShowProvider>
      <WorldExposureScope>
        {multiplier !== null && <Exposure multiplier={multiplier} />}
        <EnvironmentLayer settings={environmentSettingsOf(properties)} sky={null} />
      </WorldExposureScope>
    </ViewShowProvider>
  );
}

async function mount(properties: Record<string, string>, multiplier: number | null) {
  const renderer = await ReactThreeTestRenderer.create(layer(properties, multiplier));
  return { renderer, scene: renderer.scene.instance as THREE.Scene };
}

/** The background's 8-bit sRGB hex, as the frame shows the colour before the tone curve. */
function backgroundHex(scene: THREE.Scene): string {
  return new THREE.Color().fromArray(textureTexel(scene.background as THREE.DataTexture)).getHexString();
}

const BACKGROUND_COLOR = { background_mode: '1', background_color: 'Color(0.2, 0.2, 0.2, 1)' };

describe('<EnvironmentLayer> colour background under an exposure', () => {
  it('scales the colour in sRGB, so 0.2 becomes 0.4 at an exposure of 2', async () => {
    const { scene } = await mount(BACKGROUND_COLOR, 2);
    expect(backgroundHex(scene)).toBe('666666');
  });

  it('scales the project clear colour of a BG_CLEAR_COLOR background, 0.3 becoming 0.6', async () => {
    const { scene } = await mount({ background_mode: '0' }, 2);
    expect(backgroundHex(scene)).toBe('999999');
  });

  it('scales the colour once more by background_energy_multiplier', async () => {
    const { scene } = await mount({ ...BACKGROUND_COLOR, background_energy_multiplier: '2' }, 2);
    expect(backgroundHex(scene)).toBe('cccccc');
  });

  describe('drawn at another exposure', () => {
    const camera = new THREE.PerspectiveCamera();
    /** The background's hex in a render of `scene` at `exposure`. */
    function backgroundHexAt(scene: THREE.Scene, exposure: number | null): string {
      return drawAtExposure(scene, exposure, () => {
        fireSceneRender(scene, camera);
        return backgroundHex(scene);
      });
    }

    it('scales the colour in sRGB by that exposure, so 0.2 becomes 0.6 at 3', async () => {
      const { scene } = await mount(BACKGROUND_COLOR, 2);
      expect(backgroundHexAt(scene, 3)).toBe('999999');
    });

    it('draws the colour as it is at no exposure', async () => {
      const { scene } = await mount(BACKGROUND_COLOR, 2);
      expect(backgroundHexAt(scene, null)).toBe('333333');
    });

    it('draws the background it holds again in the next render', async () => {
      const { scene } = await mount(BACKGROUND_COLOR, 2);
      const held = scene.background;
      backgroundHexAt(scene, 3);
      fireSceneRender(scene, camera);
      expect(scene.background).toBe(held);
    });

    it('draws with the one texture again at the same exposure', async () => {
      const { scene } = await mount(BACKGROUND_COLOR, 2);
      const drawnTexture = () =>
        drawAtExposure(scene, 3, () => {
          fireSceneRender(scene, camera);
          return scene.background;
        });
      expect(drawnTexture()).toBe(drawnTexture());
    });

    it.each([
      ['a colour', BACKGROUND_COLOR],
      ['an unresolved sky', { background_mode: '2' }],
    ])('keeps the clear colour an interior capture stages over %s', async (_name, properties) => {
      const { scene } = await mount(properties, 2);
      const clearColor = new THREE.Color(0x123456);
      drawAtExposure(scene, 3, () => {
        scene.background = clearColor;
        drawAsProbeCapture(
          { isInterior: true, hasShadows: false, isRealTime: false, meshLodThreshold: 1 },
          () => fireSceneRender(scene, new THREE.PerspectiveCamera())
        );
      });
      expect(scene.background).toBe(clearColor);
    });
  });

  it('leaves the colour alone in a world with no CameraAttributes', async () => {
    const { scene } = await mount(BACKGROUND_COLOR, null);
    expect(backgroundHex(scene)).toBe('333333');
  });

  it('draws black under an exposure of 0 (edge case)', async () => {
    const { scene } = await mount(BACKGROUND_COLOR, 0);
    expect(backgroundHex(scene)).toBe('000000');
  });

  it('converts a colour scaled past 1 as the sRGB curve does, without a clamp (edge case)', async () => {
    const { scene } = await mount(BACKGROUND_COLOR, 8);
    const [red] = textureTexel(scene.background as THREE.DataTexture);
    expect(red).toBeCloseTo(sRGBToLinearRGB(1.6, 1.6, 1.6)[0], 5);
  });

  it('scales the colour of a fogged background and its brightness, as Godot scales both', async () => {
    const { scene } = await mount(
      { ...BACKGROUND_COLOR, background_energy_multiplier: '2', fog_enabled: 'true' },
      2
    );
    await vi.waitFor(() => {
      drawAtExposure(scene, 2, () => fireSceneRender(scene, new THREE.PerspectiveCamera()));
      expect(fogSky.drawIn).toHaveBeenCalled();
    });

    expect(fogSky.setClearColor).toHaveBeenLastCalledWith({ r: 0.8, g: 0.8, b: 0.8, a: 1 });
    expect(fogSky.drawIn).toHaveBeenLastCalledWith(scene, 4, expect.any(THREE.Euler));
    expect(scene.background).toBeNull();
  });
});

describe('<EnvironmentLayer> fogged colour background under a sun', () => {
  /** A sun whose energy and layer mask are both `mask`. */
  function layeredSun(mask: number): THREE.DirectionalLight {
    const sun = new THREE.DirectionalLight();
    sun.userData = {
      ...visualLayersUserData(mask),
      ...skyLightUserData({ drawsInSky: true, energy: mask, size: 0 }),
    };
    return sun;
  }

  /** The energies the fog sky's lights hold in a render at an exposure of 2, or null for none set. */
  async function sunEnergies(
    fog: Record<string, string>,
    cullMask: number,
    suns: readonly THREE.DirectionalLight[] = [layeredSun(1), layeredSun(2)]
  ): Promise<number[] | null> {
    fogSky.setLights.mockClear();
    fogSky.drawIn.mockClear();
    const { renderer, scene } = await mount({ ...BACKGROUND_COLOR, fog_enabled: 'true', ...fog }, 2);
    scene.add(...suns);
    const view = new THREE.PerspectiveCamera();
    setCameraCullMask(view, cullMask);
    await vi.waitFor(async () => {
      await renderer.advanceFrames(1, 0);
      drawAtExposure(scene, 2, () => fireSceneRender(scene, view));
      expect(fogSky.drawIn).toHaveBeenCalled();
    });
    const lights = fogSky.setLights.mock.lastCall?.[0] as { energy: number }[] | undefined;
    return lights?.map(({ energy }) => energy) ?? null;
  }

  it('scatters the suns on the mask of the camera, each at its exposed energy (sky.cpp:1059-1087)', async () => {
    expect(await sunEnergies({ fog_sun_scatter: '0.5' }, 3)).toEqual([2, 4]);
    expect(await sunEnergies({ fog_sun_scatter: '0.5' }, 2)).toEqual([4]);
  });

  it('scales a sun that declares no sky energy once, as a GLB sun', async () => {
    const energy = godotEnergyOfIntensity(3);
    const suns = [new THREE.DirectionalLight(0xffffff, 3)];
    expect(await sunEnergies({ fog_sun_scatter: '0.5' }, 1, suns)).toEqual([2 * energy]);
  });

  it('reads the suns before its first render, which a reflection probe can capture', async () => {
    fogSky.setLights.mockClear();
    fogSky.drawIn.mockClear();
    const { renderer, scene } = await mount(BACKGROUND_COLOR, 1);
    await renderer.update(
      <>
        {layer({ ...BACKGROUND_COLOR, fog_enabled: 'true', fog_sun_scatter: '0.5' }, 1)}
        <primitive object={layeredSun(1)} />
      </>
    );
    await vi.waitFor(() => {
      fireSceneRender(scene, new THREE.PerspectiveCamera());
      expect(fogSky.drawIn).toHaveBeenCalled();
    });
    expect(fogSky.setLights).toHaveBeenCalledBefore(fogSky.drawIn);
    expect(fogSky.setLights.mock.calls[0]![0]).toMatchObject([{ energy: 1 }]);
  });

  it('reads no sun at a sun scatter of 0', async () => {
    expect(await sunEnergies({ fog_sun_scatter: '0' }, 3)).toBeNull();
  });
});

describe('<EnvironmentLayer> flat ambient under an exposure', () => {
  const ambientIntensity = async (properties: Record<string, string>, multiplier: number) => {
    const { renderer } = await mount(properties, multiplier);
    return shownAmbientLights(renderer.scene.instance as THREE.Object3D)[0]!.intensity;
  };

  it('leaves a COLOR ambient unscaled', async () => {
    const intensity = await ambientIntensity(
      { ...BACKGROUND_COLOR, ambient_light_source: '2', ambient_light_color: 'Color(0.3, 0.3, 0.3, 1)' },
      2
    );
    expect(intensity).toBeCloseTo(LIGHT_INTENSITY_SCALE, 10);
  });

  it('leaves a BG ambient over a colour background unscaled', async () => {
    expect(await ambientIntensity(BACKGROUND_COLOR, 2)).toBeCloseTo(LIGHT_INTENSITY_SCALE, 10);
  });
});
