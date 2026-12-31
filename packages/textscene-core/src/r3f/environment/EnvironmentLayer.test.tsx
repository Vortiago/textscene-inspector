/** The background, the fog and the screen-space effects one Environment draws into its world's scene. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { EnvironmentLayer } from './EnvironmentLayer';
import { CaptureRenderer } from '../testing/CaptureRenderer';
import { VolumetricFogPass } from '../fog/volumetricFogPass';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawInDebugMode } from '../debugDraw/debugDraw.testkit';
import { drawAsProbeCapture } from '../testing/worldRenders';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender';
import { renderedEnvironmentFog } from '../fog/fogFrame';
import { environmentSettingsOf } from '../../resources/environment/testing/environmentSettings';
import type { ViewQuality } from '@textscene/utils/viewShow';
import * as lazy from '../../resources/useLazyModule';
import { loadDepthDraw } from '../screenSpaceEffects/depthDraw';
import { loadLastFrameDraw } from '../screenSpaceEffects/lastFrameDraw';
import { loadReflectionDraw } from '../screenSpaceReflection/reflectionDraw';
import { loadOcclusionDraw } from '../screenSpaceAmbientOcclusion/occlusionDraw';
import { loadIndirectLightDraw } from '../screenSpaceIndirectLighting/indirectLightDraw';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { decodeSky } from '../../resources/sky/decode';
import type { AuthoredSky } from '../../resources/sky/types';
import * as logger from '@textscene/utils/logger';

/** The project the layer reads, written by each test that needs another. */
const project = vi.hoisted(() => ({ settings: null as Record<string, string> | null }));

vi.mock('../contexts/ProjectSettingsContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../contexts/ProjectSettingsContext')>();
  return {
    ...actual,
    useProjectSettings: () => ({ ...actual.useProjectSettings(), settings: project.settings }),
  };
});

const SCATTERS_NOTHING = { 'rendering/environment/subsurface_scattering/subsurface_scattering_quality': '0' };

/** `showFog` is the viewport's Fog toggle. */
interface MountOptions {
  showFog?: boolean;
  quality?: Partial<ViewQuality>;
}

function layer(properties: Record<string, string>, { showFog = true, quality = {} }: MountOptions) {
  return (
    <ViewShowProvider show={{ fog: showFog }} quality={quality}>
      <EnvironmentLayer settings={environmentSettingsOf(properties)} sky={null} />
    </ViewShowProvider>
  );
}

async function mountLayer(properties: Record<string, string>, options: MountOptions = {}) {
  const captured = { current: null as THREE.WebGLRenderer | null };
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <CaptureRenderer captured={captured} />
      {layer(properties, options)}
    </>
  );
  const scene = renderer.scene.instance as THREE.Scene;
  return {
    scene,
    gl: captured.current!,
    unmount: () => renderer.unmount(),
  };
}

describe('<EnvironmentLayer> background', () => {
  it('draws a colour background as a texture, which the fog can reach', async () => {
    const { scene } = await mountLayer({
      background_mode: '1',
      background_color: 'Color(0.2, 0.3, 0.4, 1)',
    });
    expect((scene.background as THREE.DataTexture | null)?.isDataTexture).toBe(true);
  });

  it.each([
    ['a colour', '1'],
    ['an unresolved sky', '2'],
  ])('draws %s in no Overdraw view (render_forward_clustered.cpp:1984)', async (_name, background_mode) => {
    const { scene } = await mountLayer({ background_mode });
    const shown = scene.background;
    const camera = new THREE.PerspectiveCamera();
    drawInDebugMode(DebugDraw.OVERDRAW, () => fireSceneRender(scene, camera));
    const inOverdraw = scene.background;
    fireSceneRender(scene, camera);
    expect(shown).not.toBeNull();
    expect([inOverdraw, scene.background]).toEqual([null, shown]);
  });

  it('keeps the clear colour an interior capture stages over an unresolved sky', async () => {
    const { scene } = await mountLayer({ background_mode: '2' });
    const clearColor = new THREE.Color(0x123456);
    scene.background = clearColor;
    const interior = { isInterior: true, hasShadows: false, isRealTime: false, meshLodThreshold: 1 };
    drawAsProbeCapture(interior, () => fireSceneRender(scene, new THREE.PerspectiveCamera()));
    expect(scene.background).toBe(clearColor);
  });

  it('restores the background it found on unmount', async () => {
    const { scene, unmount } = await mountLayer({ background_mode: '1' });
    await unmount();
    expect(scene.background).toBeNull();
  });
});

describe('<EnvironmentLayer> fog', () => {
  afterEach(() => {
    project.settings = null;
    vi.restoreAllMocks();
  });

  it('draws the fog of an Environment that enables it', async () => {
    const { scene } = await mountLayer({ volumetric_fog_enabled: 'true' });
    expect(scene.fog).not.toBeNull();
  });

  it.each([
    { method: 'forward_plus', depthFog: 'false', passes: 1, showsFog: true },
    { method: 'forward_plus', depthFog: 'true', passes: 1, showsFog: true },
    { method: 'mobile', depthFog: 'false', passes: 0, showsFog: false },
    { method: 'gl_compatibility', depthFog: 'false', passes: 0, showsFog: false },
    { method: 'mobile', depthFog: 'true', passes: 0, showsFog: true },
    { method: 'gl_compatibility', depthFog: 'true', passes: 0, showsFog: true },
  ])(
    'draws $passes volumetric passes in a $method project with fog_enabled $depthFog',
    async ({ method, depthFog, passes, showsFog }) => {
      project.settings = { 'rendering/renderer/rendering_method': method };
      const prepare = vi.spyOn(VolumetricFogPass.prototype, 'prepare').mockReturnValue(0);
      const { scene, gl } = await mountLayer({ fog_enabled: depthFog, volumetric_fog_enabled: 'true' });
      gl.shadowMap.render([], scene, new THREE.PerspectiveCamera());
      expect(prepare).toHaveBeenCalledTimes(passes);
      expect(scene.fog !== null).toBe(showsFog);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'])(
    'draws the depth fog of an Environment that also enables volumetric fog in a %s project',
    async (method) => {
      project.settings = { 'rendering/renderer/rendering_method': method };
      vi.spyOn(VolumetricFogPass.prototype, 'prepare').mockReturnValue(0);
      const { scene, gl } = await mountLayer({
        fog_enabled: 'true',
        fog_density: '0.25',
        volumetric_fog_enabled: 'true',
      });
      const camera = new THREE.PerspectiveCamera();
      gl.shadowMap.render([], scene, camera);
      const drawnDensity = renderedEnvironmentFog()?.density;
      fireSceneRenderEnd(scene, camera);
      expect(drawnDensity).toBe(0.25);
      expect(renderedEnvironmentFog()).toBeUndefined();
    }
  );

  it('draws no fog while the viewport hides it', async () => {
    const { scene } = await mountLayer(
      { fog_enabled: 'true', volumetric_fog_enabled: 'true' },
      { showFog: false }
    );
    expect(scene.fog).toBeNull();
  });

  it('restores the edited fog settings when quality returns to scene defaults', async () => {
    const hidden = { quality: { fog: false } };
    const renderer = await ReactThreeTestRenderer.create(layer({ fog_enabled: 'true' }, hidden));
    const scene = renderer.scene.instance as THREE.Scene;
    expect(scene.fog).toBeNull();
    const edited = { fog_enabled: 'false', volumetric_fog_enabled: 'true' };
    await renderer.update(layer(edited, hidden));
    expect(scene.fog).toBeNull();
    await renderer.update(layer(edited, {}));
    expect(scene.fog).not.toBeNull();
    await renderer.unmount();
  });

  it('draws no fog for an Environment without one (edge case)', async () => {
    const { scene } = await mountLayer({});
    expect(scene.fog).toBeNull();
  });
});

describe('<EnvironmentLayer> screen-space effects', () => {
  const EFFECTS = 'ScreenSpaceEffects';

  it.each(['ssr_enabled', 'ssao_enabled'])('mounts the effects of an Environment with %s', async (key) => {
    const { scene } = await mountLayer({ [key]: 'true' });
    expect(scene.getObjectByName(EFFECTS)).toBeDefined();
  });

  afterEach(() => {
    project.settings = null;
    vi.restoreAllMocks();
  });

  it.each([
    { ssao: true, ssil: false, ssr: false, depth: true, lastFrame: false },
    { ssao: false, ssil: false, ssr: true, depth: false, lastFrame: true },
    { ssao: false, ssil: true, ssr: false, depth: true, lastFrame: true },
    { ssao: false, ssil: false, ssr: false, depth: false, lastFrame: false },
  ])(
    'requests only the shared inputs needed for $ssao SSAO, $ssil SSIL and $ssr SSR',
    async ({ ssao, ssil, ssr, depth, lastFrame }) => {
      const loads = vi.spyOn(lazy, 'useLazyModuleState');
      const { unmount } = await mountLayer(
        { ssao_enabled: 'true', ssil_enabled: 'true', ssr_enabled: 'true' },
        { quality: { ssao, ssil, ssr } }
      );
      expect(loads).toHaveBeenCalledWith(loadOcclusionDraw, ssao);
      expect(loads).toHaveBeenCalledWith(loadIndirectLightDraw, ssil);
      expect(loads).toHaveBeenCalledWith(loadReflectionDraw, ssr);
      expect(loads).toHaveBeenCalledWith(loadDepthDraw, depth);
      expect(loads).toHaveBeenCalledWith(loadLastFrameDraw, lastFrame);
      await unmount();
    }
  );

  it('mounts no pass for an Environment without either, so no surface reads one', async () => {
    project.settings = SCATTERS_NOTHING;
    const { scene } = await mountLayer({ ssao_enabled: 'false' });
    expect(scene.getObjectByName(EFFECTS)).toBeUndefined();
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsReflection]).toBe(0);
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(0);
  });

  it("mounts the effects in a project that scatters, as any surface's material can ask for it", async () => {
    const { scene } = await mountLayer({});
    expect(scene.getObjectByName(EFFECTS)).toBeDefined();
  });

  it('takes the effects off the scene on unmount', async () => {
    const { scene, unmount } = await mountLayer({ ssao_enabled: 'true' });
    await unmount();
    expect(scene.getObjectByName(EFFECTS)).toBeUndefined();
  });
});

describe('<EnvironmentLayer> sky shader errors', () => {
  // The first import of the sky translator alone can outlast the wait below.
  beforeAll(() => import('../../resources/sky/shaderSky'));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const UNCOMPILED: AuthoredSky = decodeSky(
    {},
    {
      code: 'shader_type sky;\nvoid sky() { COLOR = 1.0; }\n',
      file: 'res://sky.gdshader',
      parameters: {},
      textures: {},
    }
  );

  /** The shader errors the view's status holds for the node at `holderPath`. */
  async function errorsAt(holderPath: string) {
    const store = createViewStatusStore();
    await ReactThreeTestRenderer.create(
      <ViewStatusProvider store={store}>
        <EnvironmentLayer
          settings={environmentSettingsOf({ background_mode: '2' })}
          sky={UNCOMPILED}
          holderPath={holderPath}
        />
      </ViewStatusProvider>
    );
    return () =>
      store.status().undrawn.find((node) => node.path === `/root/${holderPath}`)?.shaderErrors ?? [];
  }

  it("shows Godot's error in the details of the node that holds the Environment", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const errors = await errorsAt('World/Environment');
    await vi.waitFor(() => expect(errors()[0]).toMatch(/^Godot does not compile the sky shader/));
  });
});
