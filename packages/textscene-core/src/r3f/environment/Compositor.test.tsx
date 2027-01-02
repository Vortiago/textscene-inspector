/**
 * The root canvas draws every 3D frame through Godot's tonemap pass (ADR-0061): the scene into the
 * half-float world buffer, then the tonemap effect onto the canvas. It tonemaps with the Environment
 * and the auto exposure of the root world, and Godot runs the glow chain whenever the Environment
 * enables glow (`renderer_scene_render_rd.cpp:575`, `:686`).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PRACTICAL_DOF_DEFAULTS, type DofBlur } from '../../godot/rendering/environment/depthOfField';
import { Fragment, type ComponentType, type ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { waitFor } from '@testing-library/react';
import { Compositor } from './Compositor';
import { OffscreenToneMapStage, type OffscreenToneMap } from './offscreenToneMap';
import { GodotToneMapper } from './GodotToneMapper';
import type { PostProcessSettings } from '../../shaders/effects/postProcess';
import { applyGodotStencil } from '../../shaders/pipeline/stencilState';
import { drawsTransmissionPass } from '../../shaders/pipeline/transmissionPass';
import { StencilCompare, StencilFlag } from '../../godot/rendering/materials/stencil';
import { PassToneMapProvider } from './passToneMap';
import { usePublishCameraAttributes } from './worldExposure';
import { environmentSettingsOf } from '../../resources/environment/testing/environmentSettings';
import type { EnvironmentSettings } from '../../resources/environment/types';
import type { AutoExposure } from '../../resources/cameraattributes/types';
import { withProject } from '../testing/ProjectFixture';
import { withStubbedGl } from '../testing/stubbedGl';
import { CaptureRenderer } from '../testing/CaptureRenderer';
import { InWorld } from '../testing/InWorld';
import { fourSampleWorldContext, rendererOver } from '../testing/fakeWebGL2Context';
import { mipmapBiasUniform } from '../testing/mipmapBiasUniform';
import { innermostStep } from '../frameProfile/frameProfile';
import { startFrameProfile } from '../frameProfile/frameProfile.testkit';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import type { RenderStep } from '../frameProfile/frameStats';
import { renderUnderWay, type WorldRender } from '../viewportRender/worldRender';

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** One `render` of a frame: the target bound, what it drew, and whether the render cleared first. */
interface Draw {
  bound: THREE.WebGLRenderTarget | null;
  transmission: boolean;
  scene: THREE.Object3D;
  autoClear: boolean;
  render: WorldRender | null;
  mipmapBias: number;
  step: RenderStep | null;
  camera: THREE.Camera;
  /** The camera's clip y scale while it drew, and that of its inverse. */
  clipRowScale: number;
  inverseClipRowScale: number;
}

interface MountOptions {
  settings?: EnvironmentSettings | null;
  autoExposure?: AutoExposure | null;
  dofBlur?: DofBlur;
  content?: THREE.Object3D;
  Wrapper?: ComponentType<{ children: ReactNode }>;
  context?: object | null;
  viewport?: ReactNode;
}

function PublishedAttributes({
  autoExposure,
  dofBlur,
}: {
  autoExposure: AutoExposure | null;
  dofBlur: DofBlur;
}) {
  usePublishCameraAttributes({
    status: 'resolved',
    attributes: { frustum: null, exposureNormalization: 1, exposureMultiplier: 1, autoExposure, dofBlur },
  });
  return null;
}

function Content({ object }: { object: THREE.Object3D }) {
  const scene = useThree((state) => state.scene);
  if (object.parent !== scene) scene.add(object);
  return null;
}

/** Mounts the compositor in a root world, and answers the draws of each next frame. */
async function mount({
  settings = null,
  autoExposure = null,
  dofBlur = PRACTICAL_DOF_DEFAULTS,
  content = new THREE.Object3D(),
  Wrapper = Fragment,
  context = null,
  viewport,
}: MountOptions = {}): Promise<{
  gl: THREE.WebGLRenderer;
  renderer: Renderer;
  nextFrame: () => Promise<Draw[]>;
}> {
  const captured: { current: THREE.WebGLRenderer | null } = { current: null };
  const renderer = await ReactThreeTestRenderer.create(
    <Wrapper>
      <CaptureRenderer captured={captured} />
      <InWorld>
        <PublishedAttributes autoExposure={autoExposure} dofBlur={dofBlur} />
        <PassToneMapProvider settings={settings} glowMap={null} colorCorrection={null}>
          <Content object={content} />
          {viewport}
          <Compositor />
        </PassToneMapProvider>
      </InWorld>
    </Wrapper>,
    { gl: rendererOver(context) }
  );
  const nextFrame = async () => {
    const draws: Draw[] = [];
    await withStubbedGl(
      captured.current!,
      {
        onRender: (bound, scene, camera) =>
          draws.push({
            camera,
            clipRowScale: camera.projectionMatrix.elements[5]!,
            inverseClipRowScale: camera.projectionMatrixInverse.elements[5]!,
            bound,
            transmission: drawsTransmissionPass(captured.current!),
            step: innermostStep(captured.current!),
            scene,
            autoClear: captured.current!.autoClear,
            render: renderUnderWay(),
            mipmapBias: mipmapBiasUniform().value,
          }),
      },
      () => renderer.advanceFrames(1, 16)
    );
    return draws;
  };
  return { gl: captured.current!, renderer, nextFrame };
}

function namesOf(draws: Draw[]): (string | null)[] {
  return draws.map(({ bound }) => bound?.texture.name ?? null);
}

/** The chain loads on first use: a cold import under a loaded runner outlasts `waitFor`'s second. */
beforeAll(() => import('../../shaders/effects/postProcess'));

/** The passes and the project MSAA setting load independently. Wait for both in the same frame. */
async function toneMappedFrame(nextFrame: () => Promise<Draw[]>, samples?: number): Promise<Draw[]> {
  let draws: Draw[] = [];
  await waitFor(async () => {
    draws = await nextFrame();
    expect(draws.at(-1)?.bound).toBeNull();
    if (samples !== undefined) expect(draws[0]?.bound?.samples).toBe(samples);
  });
  return draws;
}

/** The settings the tone mapper draws its next frame with. */
function drawnSettings(): Promise<PostProcessSettings> {
  return new Promise((resolve) => {
    const spy = vi.spyOn(GodotToneMapper.prototype, 'render').mockImplementationOnce(function (
      this: GodotToneMapper
    ) {
      spy.mockRestore();
      resolve((this as unknown as { settings: PostProcessSettings }).settings);
    });
  });
}

const GLOW_TARGET = 'PostProcess::glow';
const LUMINANCE_TARGET = 'PostProcess::luminance';
const AUTO_EXPOSURE: AutoExposure = { scale: 0.4, minLuminance: 0, maxLuminance: 1, speed: 0.5 };

function multisampledWorld(): MountOptions {
  return {
    Wrapper: withProject('[rendering]\nanti_aliasing/quality/msaa_3d=2\n'),
    context: fourSampleWorldContext(),
  };
}

describe('<Compositor> on the root canvas', () => {
  it('draws the scene into the half-float world buffer, then tonemaps it onto the canvas', async () => {
    const { renderer, nextFrame } = await mount();
    const draws = await toneMappedFrame(nextFrame);

    expect(draws[0]?.bound?.texture.name).toBe('Canvas::world');
    expect(draws[0]?.bound?.texture.type).toBe(THREE.HalfFloatType);
    expect(draws[0]?.scene).toBe(renderer.scene.instance);
    expect(draws.at(-1)?.bound).toBeNull();
  });

  it("draws the world in Godot's rows, the camera's clip y turned for the render and back after", async () => {
    const { renderer, nextFrame } = await mount();
    const [world] = await toneMappedFrame(nextFrame);

    expect(world!.scene).toBe(renderer.scene.instance);
    expect(world!.clipRowScale).toBeLessThan(0);
    expect(world!.clipRowScale * world!.inverseClipRowScale).toBeCloseTo(1);
    expect(world!.camera.projectionMatrix.elements[5]).toBeGreaterThan(0);
  });

  it.each([false, true])('profiles its own draws when performance is enabled: %s', async (performance) => {
    const { gl, renderer, nextFrame } = await mount({
      Wrapper: ({ children }) => <ViewShowProvider show={{ performance }}>{children}</ViewShowProvider>,
    });
    await toneMappedFrame(nextFrame);
    const profile = startFrameProfile(gl, () => {});
    profile.beginFrame(0);
    const draws = await nextFrame();
    expect(draws.map(({ step }) => step)).toEqual(draws.map(() => (performance ? 'Compositor' : null)));
    expect(innermostStep(gl)).toBeNull();
    profile.stop();
    await renderer.unmount();
  });

  it('resizes the world buffer in place when the canvas resizes', async () => {
    const setSize: { current: ((width: number, height: number) => void) | null } = { current: null };
    function CaptureSetSize({ children }: { children: ReactNode }) {
      setSize.current = useThree((state) => state.setSize);
      return children;
    }
    const { nextFrame } = await mount({ Wrapper: CaptureSetSize });
    const before = (await nextFrame())[0]?.bound;
    await ReactThreeTestRenderer.act(async () => setSize.current!(64, 32));
    const after = (await nextFrame())[0]?.bound;

    expect(after).toBe(before);
    expect([after?.width, after?.height]).toEqual([64, 32]);
  });

  it("clears the world buffer in the scene's own render", async () => {
    const { nextFrame } = await mount();
    const draws = await nextFrame();

    expect(draws[0]?.autoClear).toBe(true);
  });

  it('gives the world buffer no stencil buffer while no material tests the stencil', async () => {
    const { nextFrame } = await mount();
    const draws = await nextFrame();

    expect(draws[0]?.bound).toMatchObject({ depthBuffer: true, stencilBuffer: false });
  });

  it('gives the world buffer a stencil buffer while a material tests the stencil', async () => {
    const material = new THREE.MeshBasicMaterial();
    applyGodotStencil(material, { flags: StencilFlag.WRITE, compare: StencilCompare.ALWAYS, reference: 1 });
    const { nextFrame } = await mount();
    const draws = await nextFrame();
    material.dispose();

    expect(draws[0]?.bound).toMatchObject({
      depthBuffer: true,
      stencilBuffer: true,
      depthTexture: { format: THREE.DepthStencilFormat, type: THREE.FloatType },
      resolveStencilBuffer: false,
    });
  });

  it('adds the stencil buffer when a stencil material appears later, and drops it when it leaves', async () => {
    const { nextFrame } = await mount();
    const before = (await nextFrame())[0]?.bound?.stencilBuffer;
    const material = new THREE.MeshBasicMaterial();
    applyGodotStencil(material, { flags: StencilFlag.WRITE, compare: StencilCompare.ALWAYS, reference: 1 });
    const during = (await nextFrame())[0]?.bound?.stencilBuffer;
    material.dispose();
    const after = (await nextFrame())[0]?.bound?.stencilBuffer;

    expect([before, during, after]).toEqual([false, true, false]);
  });

  // A blended draw anywhere, even off-screen, must not move the rest of the frame by a level.
  it('draws a scene with a blended surface through the same buffer', async () => {
    const blended = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ transparent: true })
    );
    const { nextFrame } = await mount({ content: blended });

    expect(namesOf(await toneMappedFrame(nextFrame))).toEqual(['Canvas::world', null]);
  });

  it('keeps depth testing but resolves only colour without depth of field', async () => {
    const { nextFrame } = await mount(multisampledWorld());
    const draws = await toneMappedFrame(nextFrame, 4);

    expect(draws[0]?.bound).toMatchObject({
      depthBuffer: true,
      depthTexture: null,
      resolveDepthBuffer: false,
      resolveStencilBuffer: false,
    });
  });

  it('keeps the four-sample world distinct from the transmission pass for screen and depth reads', async () => {
    const { nextFrame } = await mount(multisampledWorld());
    const [world] = await toneMappedFrame(nextFrame, 4);
    expect(world).toMatchObject({
      bound: { samples: 4, resolveDepthBuffer: false },
      transmission: false,
    });
  });

  it("draws the world as the root viewport's render, at the project's mipmap bias (viewport.cpp:5383)", async () => {
    const { nextFrame } = await mount({
      Wrapper: withProject('[rendering]\ntextures/default_filters/texture_mipmap_bias=-0.5\n'),
    });

    await waitFor(async () => expect((await nextFrame())[0]?.mipmapBias).toBe(-0.5));
    expect((await nextFrame())[0]?.render).toMatchObject({
      viewport: { camera: 'editor', mipmapBias: -0.5 },
      shadowAtlas: null,
      canvasView: null,
    });
  });

  it('tonemaps outside the world draw (edge case)', async () => {
    const { nextFrame } = await mount();

    expect((await toneMappedFrame(nextFrame)).at(-1)?.render).toBeNull();
  });

  /** Godot dithers in its tonemap pass (`renderer_scene_render_rd.cpp:784-797`). */
  it('dithers under use_debanding', async () => {
    const { nextFrame } = await mount({
      Wrapper: withProject('[rendering]\nanti_aliasing/quality/use_debanding=true\n'),
    });

    await toneMappedFrame(nextFrame);
    const settings = drawnSettings();
    await nextFrame();
    expect((await settings).usesDebanding).toBe(true);
  });
});

describe('<Compositor> preview quality', () => {
  it.each([
    { glow: false, autoExposure: false, dof: false },
    { glow: true, autoExposure: false, dof: false },
    { glow: false, autoExposure: true, dof: false },
    { glow: false, autoExposure: false, dof: true },
  ])('draws only requested passes for %o', async (quality) => {
    const { nextFrame, renderer } = await mount({
      settings: environmentSettingsOf({ glow_enabled: 'true' }),
      autoExposure: AUTO_EXPOSURE,
      dofBlur: { ...PRACTICAL_DOF_DEFAULTS, farEnabled: true },
      Wrapper: ({ children }) => <ViewShowProvider quality={quality}>{children}</ViewShowProvider>,
    });
    const draws = await toneMappedFrame(nextFrame);
    const targets = namesOf(draws);
    expect(targets.includes(GLOW_TARGET)).toBe(quality.glow);
    expect(targets.includes(LUMINANCE_TARGET)).toBe(quality.autoExposure);
    expect(targets.includes('PostProcess::dof blurred')).toBe(quality.dof);
    expect(draws[0]?.bound?.depthTexture?.type).toBe(THREE.FloatType);
    expect(draws[0]?.bound?.resolveDepthBuffer).toBe(quality.dof);
    await renderer.unmount();
  });
});

it('prepares a SubViewport with its own depth and stencil before its first draw on a shared world', async () => {
  const target = new THREE.WebGLRenderTarget(64, 32);
  const stage: { current: OffscreenToneMap | null } = { current: null };
  const { renderer, nextFrame } = await mount({
    viewport: (
      <OffscreenToneMapStage
        stage={stage}
        target={target}
        msaaMode={0}
        width={target.width}
        height={target.height}
        transparentBackground={false}
        usesDebanding={false}
        usesFxaa={false}
        drawsEffects
        name="Subview"
      />
    ),
  });
  try {
    const sub = stage.current!.prepareWorldBuffer();
    const firstDepth = sub.depthTexture;
    const main = (await nextFrame())[0]!.bound!;
    expect(sub.depthTexture).toMatchObject({ type: THREE.FloatType, format: THREE.DepthStencilFormat });
    expect(sub.stencilBuffer).toBe(true);
    expect(main.depthTexture).toMatchObject({ type: THREE.FloatType, format: THREE.DepthFormat });
    expect(sub.depthTexture).not.toBe(main.depthTexture);
    expect(stage.current!.prepareWorldBuffer().depthTexture).toBe(firstDepth);
  } finally {
    await renderer.unmount();
    target.dispose();
  }
});

describe('<Compositor> glow', () => {
  it('runs the glow chain when the Environment enables glow, with nothing emissive in the scene', async () => {
    const { nextFrame } = await mount({ settings: environmentSettingsOf({ glow_enabled: 'true' }) });

    expect(namesOf(await toneMappedFrame(nextFrame))).toContain(GLOW_TARGET);
  });

  it('runs no glow chain when glow is disabled', async () => {
    const { nextFrame } = await mount({ settings: environmentSettingsOf({ glow_enabled: 'false' }) });

    expect(namesOf(await toneMappedFrame(nextFrame))).toEqual(['Canvas::world', null]);
  });

  it('runs no glow chain for an enabled glow whose every level weight is zero (edge case)', async () => {
    const levels = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((level) => [`glow_levels/${level}`, '0.0']));
    const { nextFrame } = await mount({
      settings: environmentSettingsOf({ glow_enabled: 'true', ...levels }),
    });

    expect(namesOf(await toneMappedFrame(nextFrame))).not.toContain(GLOW_TARGET);
  });
});

describe('<Compositor> auto exposure', () => {
  // Godot reduces the luminance whenever the camera attributes enable it (`renderer_scene_render_rd.cpp:551`).
  it('reads the luminance of the world for an auto exposure, with no Environment', async () => {
    const { nextFrame } = await mount({ autoExposure: AUTO_EXPOSURE });

    expect(namesOf(await toneMappedFrame(nextFrame))).toContain(LUMINANCE_TARGET);
  });

  it('reads no luminance without one', async () => {
    const { nextFrame } = await mount();

    expect(namesOf(await toneMappedFrame(nextFrame))).not.toContain(LUMINANCE_TARGET);
  });
});

describe('<Compositor> depth of field', () => {
  const FAR_BLUR: DofBlur = { ...PRACTICAL_DOF_DEFAULTS, farEnabled: true };

  it('resolves the multisampled depth texture for the blur', async () => {
    const { nextFrame } = await mount({ ...multisampledWorld(), dofBlur: FAR_BLUR });
    const draws = await toneMappedFrame(nextFrame, 4);

    expect(draws[0]?.bound?.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(draws[0]?.bound).toMatchObject({ resolveDepthBuffer: true, stencilBuffer: false });
    expect(namesOf(draws)).toContain('PostProcess::dof blurred');
  });

  it('resolves packed depth and stencil together when a stencil material appears during blur', async () => {
    const { nextFrame } = await mount({ ...multisampledWorld(), dofBlur: FAR_BLUR });
    const initial = await toneMappedFrame(nextFrame, 4);
    expect(initial[0]?.bound?.depthTexture?.format).toBe(THREE.DepthFormat);
    const material = new THREE.MeshBasicMaterial();
    applyGodotStencil(material, { flags: StencilFlag.WRITE, compare: StencilCompare.ALWAYS, reference: 1 });
    try {
      const packed = (await nextFrame())[0]?.bound;
      expect(packed?.depthTexture?.format).toBe(THREE.DepthStencilFormat);
      expect(packed).toMatchObject({
        samples: 4,
        stencilBuffer: true,
        resolveDepthBuffer: true,
        resolveStencilBuffer: true,
      });
    } finally {
      material.dispose();
    }
    const restored = (await nextFrame())[0]?.bound;
    expect(restored?.depthTexture?.format).toBe(THREE.DepthFormat);
    expect(restored).toMatchObject({ samples: 4, stencilBuffer: false, resolveDepthBuffer: true });
  });

  it('keeps single-sample depth shareable even when the attributes blur nothing', async () => {
    const { nextFrame } = await mount();
    const draws = await toneMappedFrame(nextFrame);

    expect(draws[0]?.bound?.depthTexture).toMatchObject({ format: THREE.DepthFormat, type: THREE.FloatType });
    expect(namesOf(draws)).toEqual(['Canvas::world', null]);
  });
});
