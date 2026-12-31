/**
 * The sky bakes the lights the scene draws after they settle, and bakes again when they change.
 * The build itself needs a real GL context, so it is replaced by a spy on the lights it receives.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { PRACTICAL_DOF_DEFAULTS } from '../../godot/rendering/environment/depthOfField';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createPortal } from '@react-three/fiber';
import type { SkyEnvironment, SkyEnvironmentInput } from '../../resources/sky/build';
import type { AuthoredSky } from '../../resources/sky/types';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import type { SamplerValue } from '../../shaders/uniforms/samplerUniform';
import { withProject } from '../testing/ProjectFixture';
import { SkyLayer } from './SkyLayer';
import { ownEnvironmentChanges, ShownEnvironment, useOwnEnvironment } from '../environment/sceneEnvironment';
import { skyLightUserData } from './skyLight';
import { cameraCullMask, setCameraCullMask, visualLayersUserData } from '../visualLayers';
import { observeSceneCamera } from '../sceneRenderCamera';
import { renderedSky, skyEnergies, skyRotation } from './skyRadiance';
import { REFLECTION_SLOT, shownValues, skyLayersSlot } from './skyRadiance.testkit';
import { boundHandle, recordTextures, RendererProbe, withRenderTargets } from '../../testing/recordingWebGL';
import { MAX_ROUGHNESS_LOD, skyOctmapLayout } from '../../godot/rendering/environment/skyReflection';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender';
import { WorldExposureScope, usePublishCameraAttributes } from '../environment/worldExposure';
import { drawAtExposure, useSceneExposure } from '../exposure/sceneExposure';
import { drawAsProbeCapture } from '../testing/worldRenders';
import { stageCapture } from '../reflectionProbe/captureStage';
import { noteRealTimeProbes } from '../reflectionProbe/realTimeCaptures';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { SkyBackdrop } from './skyBackground';
import { noteLiveTargetDrawn } from '../liveTargets';
import { publishedCanvasTarget } from '../liveTargets.testkit';
import { fakeTiledUploads } from '../tiledUpload/fakeTiledUploads.testkit';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawInDebugMode } from '../debugDraw/debugDraw.testkit';
import { skiesBehindChange } from '../viewStatus/awaitedWork';

const bakes = vi.hoisted((): SkyEnvironmentInput[] => []);
/** What the next bake returns on its renderer: null, as a headless renderer gives, unless a test sets it. */
const built = vi.hoisted(() => ({ next: null as ((gl: THREE.WebGLRenderer) => SkyEnvironment) | null }));

vi.mock('../../resources/sky/shaderSky', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../resources/sky/shaderSky')>()),
  buildShaderSkyEnvironment: (gl: THREE.WebGLRenderer, input: SkyEnvironmentInput) => {
    bakes.push(input);
    const environment = built.next?.(gl) ?? null;
    // As the build does: a sky that paints no background gets none.
    return environment && !input.asBackground ? { ...environment, background: null } : environment;
  },
}));

// The translator loaded from the first render on, so a test's first frame can bake.
vi.mock('./skyTranspiler', async () => {
  const transpiler = await import('../../resources/sky/shaderSky');
  return { useSkyTranslator: () => ({ transpiler, isReady: true, loadFailure: null }) };
});

/** The texture parameters the sky's shader samples, loaded: none unless a test sets them. */
const NO_TEXTURES: Readonly<Record<string, SamplerValue>> = {};
const loaded = vi.hoisted(() => ({ textures: {} as Readonly<Record<string, SamplerValue>> }));

vi.mock('../shaderTextures/shaderTextures', () => ({
  useShaderTextures: () => [loaded.textures, null],
}));

const NO_ROTATION = { x: 0, y: 0, z: 0 };

/** The default clear colour an interior capture draws over. */
const CLEAR_COLOR = new THREE.Color(0.3, 0.3, 0.3);

/** The Environment each scene of these tests shows, which the sky belongs to. */
const ENVIRONMENT = {};

function ShownSkyLayer(props: React.ComponentProps<typeof SkyLayer>) {
  return (
    <ShownEnvironment environment={ENVIRONMENT}>
      <SkyLayer {...props} />
    </ShownEnvironment>
  );
}

/**
 * A panorama sky and a procedural one, new for each test: a sky's radiance update lives as long as
 * the sky (`radianceUpdateOf`).
 */
let panoramaSky: AuthoredSky;
let proceduralSky: AuthoredSky;

beforeEach(() => {
  panoramaSky = decodeSky({}, skyMaterialText('PanoramaSkyMaterial', {}, {})!);
  proceduralSky = decodeSky({}, skyMaterialText('ProceduralSkyMaterial', {}, {})!);
});

function Scene({ lights }: { lights: number }) {
  return (
    <>
      <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
      {Array.from({ length: lights }, (_, i) => (
        <directionalLight key={i} position={[i + 1, 2, 3]} />
      ))}
    </>
  );
}

const lastBake = () => bakes[bakes.length - 1];

/** The energy at which a surface in `scene`'s render reads the ambient, from the last radiance layer. */
const ambientRead = (scene: THREE.Scene) => scene.environmentIntensity * skyEnergies[MAX_ROUGHNESS_LOD]!;

/** The energy each layer of the shown radiance holds. */
const layerEnergies = () => Array.from(skyEnergies);

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** In `act`, so the key a frame sets reaches the bake effect before the assertion. */
const advance = (renderer: Renderer, frames: number) =>
  ReactThreeTestRenderer.act(() => renderer.advanceFrames(frames, 0));

afterEach(() => {
  bakes.length = 0;
  built.next = null;
  loaded.textures = NO_TEXTURES;
});

/** A sky background that keeps the intensity and the rotation of the render that draws it. */
class RecordingBackdrop extends SkyBackdrop {
  intensity: number | null = null;
  readonly paintedRotation = new THREE.Euler();

  constructor() {
    super(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  }

  protected override paint(intensity: number, rotation: THREE.Euler): void {
    this.intensity = intensity;
    this.paintedRotation.copy(rotation);
  }
}

/** An environment as a bake on `gl` leaves it, its layer array set up, freed by `dispose`. */
function skyEnvironment(dispose: () => void = () => {}): (gl: THREE.WebGLRenderer) => SkyEnvironment {
  return (gl) => {
    const target = new THREE.WebGLArrayRenderTarget(1, 1, 8);
    gl.initRenderTarget(target);
    const layers = { layout: skyOctmapLayout(32, 8), target };
    return {
      background: new RecordingBackdrop(),
      layers,
      dispose,
    };
  };
}

/** The sky background a render of `scene` drew, read before the render ends. */
function drawnBackground(scene: THREE.Scene): RecordingBackdrop | undefined {
  return scene.children.find(
    (child): child is RecordingBackdrop => child instanceof RecordingBackdrop && child.visible
  );
}

/** The brightness of the sky background a render of `scene` drew, or null for none. */
function drawnBackgroundIntensity(scene: THREE.Scene): number | null {
  return drawnBackground(scene)?.intensity ?? null;
}

interface Mounted {
  scene: THREE.Scene;
  gl: THREE.WebGLRenderer;
  /** Renders `element` in place of the mounted one, as the same tree. */
  update: (element: React.ReactNode) => Promise<void>;
  /** Runs `frames` frames of the mounted tree. */
  advanceFrames: (frames: number) => Promise<void>;
}

/**
 * Mounts `element` until the test ends and runs the frame that bakes its sky, recording the textures
 * from the start.
 */
async function mount(element: React.ReactNode): Promise<Mounted> {
  let gl: THREE.WebGLRenderer | undefined;
  const withProbe = (child: React.ReactNode) => (
    <>
      <RendererProbe onRenderer={(renderer) => (gl = renderer)} />
      {child}
    </>
  );
  const root = await ReactThreeTestRenderer.create(withProbe(element), { gl: withRenderTargets });
  onTestFinished(() => root.unmount());
  recordTextures(gl!);
  await advance(root, 1);
  const scene = root.scene.instance as unknown as THREE.Scene;
  return {
    scene,
    gl: gl!,
    update: (next) => root.update(withProbe(next)),
    advanceFrames: (frames) => advance(root, frames),
  };
}

/** Starts a render of `scene`, and gives the layer array every lit material samples in it. */
function sampledInRender(gl: THREE.WebGLRenderer, scene: THREE.Scene): unknown {
  fireSceneRender(scene, new THREE.PerspectiveCamera());
  return boundHandle(gl, skyLayersSlot);
}

/** A sky in the root scene, and one in a scene of its own, as a sub-viewport renders it. */
function TwoSkies({ subScene }: { subScene: THREE.Scene }) {
  return (
    <>
      <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
      {createPortal(
        // Another Sky resource: scenes that draw one Sky share its bakes, as Godot shares its radiance.
        <ShownSkyLayer sky={{ ...panoramaSky }} rotation={NO_ROTATION} />,
        subScene
      )}
    </>
  );
}

describe('SkyLayer', () => {
  it('waits for a frame to read the lights before it bakes', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Scene lights={1} />);
    expect(bakes).toHaveLength(0);

    await advance(renderer, 1);

    expect(bakes).toHaveLength(1);
    expect(lastBake()?.lights).toHaveLength(1);
  });

  it('moves the lights into its bake when a light unmounts after the bake, with no new bake', async () => {
    // The editor preview sun does this when the scene's own sun arrives. A stale bake keeps its
    // disc, and every glossy surface reflects it.
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene, update, advanceFrames } = await mount(<Scene lights={2} />);

    await update(<Scene lights={1} />);
    await advanceFrames(1);
    fireSceneRender(scene, new THREE.PerspectiveCamera());

    expect([bakes.length, recorded.lightCounts.at(-1)]).toEqual([1, 1]);
  });

  it.each([true, false])(
    'bakes the background only when the sky paints it (asBackground %s)',
    async (asBackground) => {
      const renderer = await ReactThreeTestRenderer.create(
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} asBackground={asBackground} />
      );
      await advance(renderer, 1);

      expect(lastBake()?.asBackground).toBe(asBackground);
    }
  );

  it('does not bake again while the lights stay the same', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Scene lights={1} />);
    await advance(renderer, 3);

    expect(bakes).toHaveLength(1);
  });

  it('leaves out a light that declares it draws nothing in the sky', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
        <directionalLight position={[1, 2, 3]} />
        <directionalLight
          position={[3, 2, 1]}
          userData={skyLightUserData({ drawsInSky: false, energy: 1, size: 0 })}
        />
      </>
    );
    await advance(renderer, 1);

    expect(lastBake()?.lights).toHaveLength(1);
  });

  it('draws a light at its declared energy, though it lights no surface (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
        <directionalLight
          intensity={0}
          userData={skyLightUserData({ drawsInSky: true, energy: 2, size: 0 })}
        />
      </>
    );
    await advance(renderer, 1);

    expect(lastBake()?.lights[0]?.energy).toBe(2);
  });

  it('draws a light’s sun disc at its declared size', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
        <directionalLight userData={skyLightUserData({ drawsInSky: true, energy: 1, size: 0.25 })} />
      </>
    );
    await advance(renderer, 1);

    expect(lastBake()?.lights[0]?.size).toBe(0.25);
  });

  it('draws a light that declares nothing at its intensity over the scale (error case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
        <directionalLight intensity={Math.PI * 3} />
      </>
    );
    await advance(renderer, 1);

    expect(lastBake()?.lights[0]?.energy).toBeCloseTo(3);
  });

  it("points the lit materials at its sky's layer array before each render of its scene", async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(<Scene lights={1} />);

    expect(sampledInRender(gl, scene)).toBeDefined();
  });

  it("samples each scene's own sky in each scene's render", async () => {
    built.next = skyEnvironment();
    const subScene = new THREE.Scene();
    const { scene, gl } = await mount(<TwoSkies subScene={subScene} />);

    const [main, sub, mainAgain] = [scene, subScene, scene].map((rendered) => sampledInRender(gl, rendered));

    expect(sub).not.toBe(main);
    expect(mainAgain).toBe(main);
  });

  it('shows its share of the ambient with its layers', async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(
      <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} contribution={0.25} />
    );

    sampledInRender(gl, scene);

    expect(shownValues[0]).toBe(0.25);
  });

  it('shows whether surfaces reflect it, apart from its ambient', async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(
      <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} reflects={false} />
    );

    sampledInRender(gl, scene);

    expect([shownValues[REFLECTION_SLOT], shownValues[0]]).toEqual([0, 1]);
  });

  it('shows the energy and the rotation of its radiance, which the fogs read', async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(
      <ShownSkyLayer
        sky={panoramaSky}
        rotation={{ x: 0, y: Math.PI / 2, z: 0 }}

        energyMultiplier={1.5}
      />
    );

    sampledInRender(gl, scene);

    // A quarter turn about Y takes the sky's +X to the world's -Z.
    const skyForward = new THREE.Vector3(0, 0, -1).applyMatrix3(new THREE.Matrix3().fromArray(skyRotation));
    expect([Math.max(...layerEnergies()), Math.round(skyForward.x)]).toEqual([1.5, 1]);
  });

  it('leaves the renders after its scene reading a black radiance', async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    sampledInRender(gl, scene);

    fireSceneRenderEnd(scene, new THREE.PerspectiveCamera());

    expect(Math.max(...layerEnergies())).toBe(0);
  });

  it('shows a new share of the ambient without a new bake', async () => {
    built.next = skyEnvironment();
    const { scene, gl, update } = await mount(
      <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} contribution={0.25} />
    );
    const bakeCount = bakes.length;

    await update(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} contribution={0.5} />);
    sampledInRender(gl, scene);

    expect([bakes.length, shownValues[0]]).toEqual([bakeCount, 0.5]);
  });

  it("keeps the scene's other render observers running, as the visibility cull is", async () => {
    built.next = skyEnvironment();
    const { scene, gl } = await mount(<Scene lights={1} />);
    const observer = vi.fn();
    const stopObserving = observeSceneCamera(scene, observer);

    sampledInRender(gl, scene);
    stopObserving();

    expect(observer).toHaveBeenCalled();
  });

  it('shows one scene environment across bakes, so three resolves no program again', async () => {
    built.next = skyEnvironment();
    const { scene, update } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    const firstBake = scene.environment;

    built.next = skyEnvironment();
    await update(<ShownSkyLayer sky={panoramaSky} rotation={{ x: 0, y: 1, z: 0 }} />);

    expect(scene.environment).toBe(firstBake);
  });

  it('frees its environment when it unmounts', async () => {
    const dispose = vi.fn();
    built.next = skyEnvironment(dispose);
    const { scene, gl, update } = await mount(<Scene lights={1} />);
    sampledInRender(gl, scene);

    await update(<directionalLight />);

    expect(dispose).toHaveBeenCalledOnce();
  });

  it('stops showing its layers when it unmounts', async () => {
    built.next = skyEnvironment();
    const { scene, gl, update } = await mount(<Scene lights={1} />);
    sampledInRender(gl, scene);

    await update(<directionalLight />);

    expect(sampledInRender(gl, scene)).toBeUndefined();
  });

  it('bakes again when its renderer restores a lost context, which lost the bake', async () => {
    built.next = skyEnvironment();
    const { gl } = await mount(<Scene lights={1} />);
    const bakeCount = bakes.length;

    await ReactThreeTestRenderer.act(async () => {
      gl.domElement.dispatchEvent(new Event('webglcontextrestored'));
    });

    expect(bakes).toHaveLength(bakeCount + 1);
  });

  it('shows no layers when the sky cannot render (error case)', async () => {
    const { scene, gl } = await mount(<Scene lights={1} />);

    expect(sampledInRender(gl, scene)).toBeUndefined();
  });
});

describe('SkyLayer background', () => {
  beforeEach(() => {
    built.next = skyEnvironment();
  });

  const camera = new THREE.PerspectiveCamera();

  it('draws its sky behind the scene in each render, in place of a background of the scene', async () => {
    const { scene } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    fireSceneRender(scene, camera);
    expect(scene.background).toBeNull();
    expect(drawnBackground(scene)).toBeInstanceOf(RecordingBackdrop);
  });

  it('hides the sky once the render ends, so no pass outside a render draws it', async () => {
    const { scene } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    fireSceneRender(scene, camera);
    fireSceneRenderEnd(scene, camera);
    expect(drawnBackground(scene)).toBeUndefined();
  });

  it('turns the sky by its rotation, as three turns a cube background', async () => {
    const { scene } = await mount(
      <ShownSkyLayer sky={panoramaSky} rotation={{ x: 0, y: Math.PI / 2, z: 0 }} />
    );
    fireSceneRender(scene, camera);
    expect(drawnBackground(scene)!.paintedRotation.y).toBeCloseTo(Math.PI / 2);
  });

  it('draws no sky in a render that shows a background of its own, as an interior capture does', async () => {
    const { scene } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    scene.background = new THREE.Color(0.3, 0.3, 0.3);
    fireSceneRender(scene, camera);
    expect(drawnBackground(scene)).toBeUndefined();
  });

  it('takes its sky out of the scene when it unmounts', async () => {
    const { scene, update } = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    fireSceneRender(scene, camera);
    await update(null);
    expect(scene.children.some((child) => child instanceof RecordingBackdrop)).toBe(false);
  });
});

/** Publishes a CameraAttributes of `multiplier` to the world it is in. */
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

function exposed(multiplier: number, children: React.ReactNode) {
  return (
    <WorldExposureScope>
      <Exposure multiplier={multiplier} />
      {children}
    </WorldExposureScope>
  );
}

/**
 * Godot bakes the sky's radiance at `background_energy_multiplier` times the exposure, and a surface
 * reads it at the exposure again (`render_forward_clustered.cpp:1993`, `:2045`,
 * `render_scene_data_rd.cpp:241-246`), so the exposure scales the ambient and the reflection twice
 * and the background once. The sky shader scales each light's energy too (`sky.cpp:1086`).
 */
describe('SkyLayer under an exposure', () => {
  /** The sky's `background_energy_multiplier`, which a surface reads twice and the background once. */
  const ENERGY = 1.5;
  const sky = (props: Partial<React.ComponentProps<typeof SkyLayer>> = {}) => (
    <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} {...props} />
  );

  it('reads the ambient and the reflection at the sky energy squared, baked in and read again', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(sky({ energyMultiplier: 2 }));
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect(ambientRead(scene)).toBeCloseTo(4, 10);
  });

  it('reads the ambient and the reflection at the exposure squared', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect(ambientRead(scene)).toBeCloseTo(ENERGY * ENERGY * 4, 10);
  });

  it('draws the background at the exposure', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect(drawnBackgroundIntensity(scene)).toBeCloseTo(ENERGY * 2, 10);
  });

  it('draws no background when the sky paints none', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(exposed(2, sky({ asBackground: false })));
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect(drawnBackground(scene)).toBeUndefined();
  });

  it('draws a declared light at its energy times the exposure', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      exposed(
        3,
        <>
          {sky({ sky: proceduralSky })}
          <directionalLight userData={skyLightUserData({ drawsInSky: true, energy: 2, size: 0 })} />
        </>
      )
    );
    await advance(renderer, 1);
    expect(lastBake()?.lights[0]?.energy).toBe(6);
  });

  it('draws a light that declares nothing at its intensity over the scale times the exposure', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      exposed(
        2,
        <>
          {sky({ sky: proceduralSky })}
          <directionalLight intensity={Math.PI * 3} />
        </>
      )
    );
    await advance(renderer, 1);
    expect(lastBake()?.lights[0]?.energy).toBeCloseTo(6, 10);
  });

  describe('drawn at another exposure', () => {
    const camera = new THREE.PerspectiveCamera();
    /** What `read` sees in a render of `scene` at `exposure`. */
    const drawnAt = <T,>(scene: THREE.Scene, exposure: number | null, read: () => T) =>
      drawAtExposure(scene, exposure, () => {
        fireSceneRender(scene, camera);
        return read();
      });

    it('scales IBL by nits at each camera and leaves a render without attributes unscaled', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(0.25, sky({ energyMultiplier: 2, intensity: 8 })));
      fireSceneRender(scene, camera);
      expect(drawnBackgroundIntensity(scene)).toBe(4);
      expect(renderedSky()?.energyMultiplier).toBe(2);
      expect(renderedSky()?.iblExposure).toBe(2);
      expect(drawnAt(scene, 0.5, () => renderedSky()?.iblExposure)).toBe(4);
      expect(drawnAt(scene, null, () => renderedSky()?.iblExposure)).toBe(1);
    });

    it('divides GLES3 IBL exposure by the brightness already baked into the cube', async () => {
      const Project = withProject('[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
      built.next = skyEnvironment();
      const { scene } = await mount(
        <Project>{exposed(0.25, sky({ energyMultiplier: 2, intensity: 8 }))}</Project>
      );
      fireSceneRender(scene, camera);
      expect(renderedSky()?.energies[0]).toBe(4);
      expect(renderedSky()?.iblExposure).toBe(0.5);
      expect(drawnAt(scene, null, () => renderedSky()?.iblExposure)).toBe(1);
    });

    it('reads the radiance the view baked at that exposure, and its own in its next render', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      fireSceneRender(scene, camera);
      const inside = drawnAt(scene, 3, () => ambientRead(scene));
      fireSceneRender(scene, camera);

      expect(inside).toBeCloseTo(ENERGY * ENERGY * 2 * 3, 10);
      expect(ambientRead(scene)).toBeCloseTo(ENERGY * ENERGY * 4, 10);
    });

    it('draws the background at that exposure, and its own in its next render', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      const inside = drawnAt(scene, 3, () => drawnBackgroundIntensity(scene));
      fireSceneRender(scene, camera);

      expect(inside).toBeCloseTo(ENERGY * 3, 10);
      expect(drawnBackgroundIntensity(scene)).toBeCloseTo(ENERGY * 2, 10);
    });

    it('draws at no exposure as at 1', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      fireSceneRender(scene, camera);
      const inside = drawnAt(scene, null, () => [ambientRead(scene), drawnBackgroundIntensity(scene)]);
      expect(inside).toEqual([ENERGY * ENERGY * 2, ENERGY]);
    });

    it('draws no background when the sky paints none', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ asBackground: false })));
      const inside = drawnAt(scene, 3, () => drawnBackground(scene));
      expect(inside).toBeUndefined();
    });

    it('stages nothing once the sky unmounts', async () => {
      built.next = skyEnvironment();
      const { scene, update } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      await update(exposed(2, null));
      const inside = drawAtExposure(scene, 3, () => scene.environmentIntensity);
      expect(inside).toBe(1);
    });
  });

  it('bakes the noise of a debanded sky for the brightness Godot bakes at', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      exposed(2, sky({ sky: proceduralSky, energyMultiplier: ENERGY }))
    );
    await advance(renderer, 1);
    expect(lastBake()?.energy).toBeCloseTo(ENERGY * 2, 10);
  });

  it('bakes again when the exposure changes', async () => {
    const renderer = await ReactThreeTestRenderer.create(exposed(2, sky()));
    await advance(renderer, 1);
    const bakeCount = bakes.length;

    await renderer.update(exposed(5, sky()));
    await advance(renderer, 1);

    expect(bakes.length).toBeGreaterThan(bakeCount);
  });

  it('darkens the sky under an exposure of 0 (edge case)', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(exposed(0, sky({ energyMultiplier: ENERGY })));
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect([ambientRead(scene), drawnBackgroundIntensity(scene)]).toEqual([0, 0]);
  });

  it('reads a sky in a world with no CameraAttributes as before', async () => {
    built.next = skyEnvironment();
    const { scene } = await mount(
      <WorldExposureScope>{sky({ energyMultiplier: ENERGY })}</WorldExposureScope>
    );
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    expect([ambientRead(scene), drawnBackgroundIntensity(scene)]).toEqual([ENERGY * ENERGY, ENERGY]);
  });

  /**
   * A ONCE probe captures in the frame after the first view render, while the sky still filters its
   * layers, so it reads the view's bake (`renderer_scene_cull.cpp:2862-2871`, `sky.cpp:1360-1367`).
   * An ALWAYS probe draws its six faces at the world's exposure before the view in each frame, and
   * each bakes the sky it finds dirty (`renderer_scene_cull.cpp:3755-3762`, `sky.cpp:1275`).
   */
  describe('drawn by a reflection probe capture', () => {
    const view = new THREE.PerspectiveCamera();
    /** The cull masks of one ALWAYS probe that sees what `view` sees. */
    const ONE_PROBE = [cameraCullMask(view)];
    const skyLight = (
      <directionalLight userData={skyLightUserData({ drawsInSky: true, energy: 2, size: 0 })} />
    );
    /** Holds a camera's exposure of 4 over a world at 1, as a Camera3D with its own attributes. */
    function CameraAtFour() {
      useSceneExposure(4, 1);
      return null;
    }
    /** A view at 4 over a world at 1 whose sky has filtered every layer of its bake. */
    async function viewedAtFour() {
      built.next = skyEnvironment();
      const mounted = await mount(
        <>
          <OwnEnvironment />
          <CameraAtFour />
          {sky({ sky: proceduralSky, energyMultiplier: ENERGY })}
          {skyLight}
        </>
      );
      for (let render = 0; render < 10; render += 1) fireSceneRender(mounted.scene, view);
      return mounted;
    }
    /** The ambient energy a ONCE capture at the world's exposure of 1 reads. */
    const capturedAmbient = (scene: THREE.Scene, { isInterior = false } = {}) =>
      drawAtExposure(scene, 1, () => {
        drawAsProbeCapture({ isInterior, hasShadows: true, isRealTime: false, meshLodThreshold: 1 }, () =>
          fireSceneRender(scene, new THREE.PerspectiveCamera())
        );
        return ambientRead(scene);
      });
    /** The ambient energy the view reads in the frame after `scene` notes one ALWAYS probe. */
    function viewAmbientOverRealTimeProbe(scene: THREE.Scene) {
      noteRealTimeProbes(scene, ONE_PROBE);
      onTestFinished(() => noteRealTimeProbes(scene, []));
      fireSceneRender(scene, view);
      return ambientRead(scene);
    }

    it("reads the view's bake in a ONCE capture at another exposure", async () => {
      const { scene } = await viewedAtFour();

      expect(capturedAmbient(scene)).toBeCloseTo(ENERGY * 4 * ENERGY, 10);
    });

    it('builds no bake for a capture at another exposure', async () => {
      const { scene, advanceFrames } = await viewedAtFour();
      const bakeCount = bakes.length;
      capturedAmbient(scene);
      await advanceFrames(1);
      fireSceneRender(scene, view);

      expect([bakes.length - bakeCount, ambientRead(scene)]).toEqual([
        0,
        expect.closeTo(ENERGY * 4 * ENERGY * 4, 10),
      ]);
    });

    /** The layer energies each of `frames` views over an ALWAYS probe reads, in units of the sky's energy. */
    function layersOverRealTimeProbe(scene: THREE.Scene, frames: number) {
      return Array.from({ length: frames }, () => {
        viewAmbientOverRealTimeProbe(scene);
        return layerEnergies().map((energy) => energy / ENERGY);
      });
    }

    it('holds the layers of an 8 frame cycle over an ALWAYS probe, as Godot does', async () => {
      const { scene } = await viewedAtFour();
      const frames = layersOverRealTimeProbe(scene, 16);
      const world = Array<number>(8).fill(1);

      expect(frames.slice(0, 8)).toEqual([
        [1, 1, 1, 1, 1, 1, 1, 4],
        ...Array<number[]>(5).fill(world),
        [4, 1, 1, 1, 1, 1, 1, 1],
        Array<number>(8).fill(4),
      ]);
      expect(frames.slice(8)).toEqual(frames.slice(0, 8));
    });

    it('draws 2 of every 8 frames over an ALWAYS probe unlike the other 6, so 3 frames change, as in Godot', async () => {
      const { scene } = await viewedAtFour();
      // The ambient reads the last layer, and the shiny ball, at roughness 0.2, reads layers 1 and 2.
      const drawnReads = layersOverRealTimeProbe(scene, 9).map((layers) => `${layers[1]} ${layers[7]}`);
      const changed = drawnReads
        .slice(1)
        .flatMap((reads, frame) => (reads === drawnReads[frame] ? [] : [frame + 1]));

      expect([changed, new Set(drawnReads).size]).toEqual([[1, 7, 8], 3]);
    });

    it("reads, in a view over an ALWAYS probe, the layers its capture's faces baked at the world's exposure", async () => {
      const { scene } = await viewedAtFour();
      viewAmbientOverRealTimeProbe(scene);

      // Six faces bake layer 0 and filter layers 1 to 5, and the view filters layer 6: layer 7 waits.
      expect(layerEnergies()).toEqual([...Array<number>(7).fill(ENERGY), ENERGY * 4]);
    });

    it('bakes layer 0 at the world exposure in the first face of an ALWAYS capture, before the face draws', async () => {
      const { scene } = await viewedAtFour();
      noteRealTimeProbes(scene, ONE_PROBE);
      onTestFinished(() => noteRealTimeProbes(scene, []));
      const faceLayers = drawAtExposure(scene, 1, () => {
        drawAsProbeCapture(
          { isInterior: false, hasShadows: true, isRealTime: true, meshLodThreshold: 1 },
          () => fireSceneRender(scene, new THREE.PerspectiveCamera())
        );
        return layerEnergies();
      });

      expect(faceLayers).toEqual([ENERGY, ...Array<number>(7).fill(ENERGY * 4)]);
    });

    it('bakes the sky it finds dirty in a face of an ALWAYS capture, which Godot draws as a render', async () => {
      const { scene } = await viewedAtFour();
      noteRealTimeProbes(scene, ONE_PROBE);
      onTestFinished(() => noteRealTimeProbes(scene, []));
      // An Incremental sky's first face bakes layer 0 only: the sharpest reflection reads it.
      const sharpRead = drawAtExposure(scene, 1, () => {
        drawAsProbeCapture(
          { isInterior: false, hasShadows: true, isRealTime: true, meshLodThreshold: 1 },
          () => fireSceneRender(scene, new THREE.PerspectiveCamera())
        );
        return scene.environmentIntensity * skyEnergies[0]!;
      });

      expect(sharpRead).toBeCloseTo(ENERGY * ENERGY, 10);
    });

    it("reads the view's own bake again once the ALWAYS probe leaves", async () => {
      const { scene } = await viewedAtFour();
      viewAmbientOverRealTimeProbe(scene);
      noteRealTimeProbes(scene, []);
      for (let render = 0; render < 10; render += 1) fireSceneRender(scene, view);

      expect(ambientRead(scene)).toBeCloseTo(ENERGY * 4 * ENERGY * 4, 10);
    });

    it('shows no sky to an interior capture, which draws without the environment', async () => {
      const { scene } = await viewedAtFour();
      const restore = stageCapture(scene, { interior: true }, CLEAR_COLOR);
      capturedAmbient(scene, { isInterior: true });
      const shown = [scene.environmentIntensity, scene.background];
      restore();

      expect(shown).toEqual([0, CLEAR_COLOR]);
    });
  });

  /**
   * Godot bakes a sky at the exposure of the render that finds it dirty, children first, and a sky
   * that reads lights is dirty in each render at another exposure (`sky.cpp:1085-1087`,
   * `:1105-1143`, `:1275`).
   */
  describe('drawn by viewports at other exposures', () => {
    const camera = new THREE.PerspectiveCamera();
    /** A render of `scene` at `exposure`, and the ambient energy it reads. */
    const ambientDrawnAt = (scene: THREE.Scene, exposure: number) =>
      drawAtExposure(scene, exposure, () => {
        fireSceneRender(scene, camera);
        return ambientRead(scene);
      });
    const skyLight = (
      <directionalLight userData={skyLightUserData({ drawsInSky: true, energy: 2, size: 0 })} />
    );

    it('keeps the bake of the first render for a sky that reads no lights', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      ambientDrawnAt(scene, 4);

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 4 * 3, 10);
    });

    it("reads the first render's bake in the view that draws after it", async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      ambientDrawnAt(scene, 4);
      fireSceneRender(scene, camera);

      expect(ambientRead(scene)).toBeCloseTo(ENERGY * ENERGY * 4 * 2, 10);
    });

    it('keeps the bake of the first render for a sky that reads lights but has none (edge case)', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(exposed(2, sky({ sky: proceduralSky, energyMultiplier: ENERGY })));
      ambientDrawnAt(scene, 4);

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 4 * 3, 10);
    });

    it('keeps the first bake of a sky that reads lights while it still filters its layers', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(
        exposed(
          2,
          <>
            {sky({ sky: proceduralSky, energyMultiplier: ENERGY })}
            {skyLight}
          </>
        )
      );
      ambientDrawnAt(scene, 4);

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 4 * 3, 10);
    });

    it('bakes a quality sky that reads lights again in place at the exposure of each render', async () => {
      const recorded = recordedEnvironment();
      built.next = recorded.build;
      const qualitySky: AuthoredSky = { ...proceduralSky, processMode: 'quality' };
      const { scene } = await mount(
        exposed(
          2,
          <>
            {sky({ sky: qualitySky, energyMultiplier: ENERGY })}
            {skyLight}
          </>
        )
      );
      ambientDrawnAt(scene, 4);
      recorded.steps.length = 0;

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 3 * 3, 10);
      expect([bakes.length, recorded.lightEnergies.at(-1), recorded.steps.at(-1)]).toEqual([
        1,
        6,
        'every layer',
      ]);
    });

    it('keeps the first bake of a quality sky that reads no lights', async () => {
      built.next = skyEnvironment();
      const { scene } = await mount(
        exposed(2, sky({ sky: { ...panoramaSky, processMode: 'quality' }, energyMultiplier: ENERGY }))
      );
      ambientDrawnAt(scene, 4);

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 4 * 3, 10);
    });

    it('bakes a quality panorama again at each exposure while the fog scatters the sun', async () => {
      built.next = skyEnvironment();
      const qualitySky: AuthoredSky = { ...panoramaSky, processMode: 'quality' };
      const { scene } = await mount(
        exposed(
          2,
          <>
            {sky({ sky: qualitySky, energyMultiplier: ENERGY, fogScattersSun: true })}
            {skyLight}
          </>
        )
      );
      ambientDrawnAt(scene, 4);

      expect(ambientDrawnAt(scene, 3)).toBeCloseTo(ENERGY * ENERGY * 3 * 3, 10);
    });

    it("draws one background with the lights at each render's exposure, as Godot draws it live", async () => {
      const recorded = recordedEnvironment();
      built.next = recorded.build;
      const { scene } = await mount(
        exposed(
          2,
          <>
            {sky({ sky: proceduralSky })}
            {skyLight}
          </>
        )
      );
      const backgroundDrawnAt = (exposure: number) =>
        drawAtExposure(scene, exposure, () => {
          fireSceneRender(scene, camera);
          const drawn = drawnBackground(scene);
          fireSceneRenderEnd(scene, camera);
          return drawn;
        });
      const atFour = backgroundDrawnAt(4);
      const energyAtFour = recorded.lightEnergies.at(-1);
      const atThree = backgroundDrawnAt(3);

      expect([atThree === atFour, energyAtFour, recorded.lightEnergies.at(-1)]).toEqual([true, 8, 6]);
    });

    it('takes the exposure of its first render again for a new sky material', async () => {
      built.next = skyEnvironment();
      const { scene, update } = await mount(exposed(2, sky({ energyMultiplier: ENERGY })));
      ambientDrawnAt(scene, 4);
      await update(
        exposed(
          2,
          sky({ sky: { ...panoramaSky, material: { ...panoramaSky.material } }, energyMultiplier: ENERGY })
        )
      );
      ambientDrawnAt(scene, 3);

      expect(ambientDrawnAt(scene, 5)).toBeCloseTo(ENERGY * ENERGY * 3 * 5, 10);
    });

    it('notes no change of the world Environment for a bake at another exposure alone, so no probe captures again', async () => {
      built.next = recordedEnvironment().build;
      const { scene } = await mount(
        exposed(
          2,
          <>
            <OwnEnvironment />
            {sky({ sky: proceduralSky })}
            {skyLight}
          </>
        )
      );
      for (let render = 0; render < 10; render += 1) fireSceneRender(scene, camera);
      const changes = ownEnvironmentChanges(scene);
      for (let frame = 0; frame < 4; frame += 1) {
        drawAtExposure(scene, 3, () => fireSceneRender(scene, camera));
        fireSceneRender(scene, camera);
      }

      expect(ownEnvironmentChanges(scene)).toBe(changes);
    });
  });

  describe('shared by layers that draw one sky', () => {
    it('bakes one sky once for two scenes that draw it alike', async () => {
      built.next = skyEnvironment();
      const subScene = new THREE.Scene();
      await mount(
        <>
          {sky()}
          {createPortal(sky(), subScene)}
        </>
      );

      expect(bakes).toHaveLength(1);
    });

    it('keeps the bake while another layer still draws the sky', async () => {
      const dispose = vi.fn();
      built.next = skyEnvironment(dispose);
      const subScene = new THREE.Scene();
      const { update } = await mount(
        <>
          {sky()}
          {createPortal(sky(), subScene)}
        </>
      );
      await update(<>{sky()}</>);

      expect(dispose).not.toHaveBeenCalled();
    });

    it('bakes a sky that is not debanded once for two intensities', async () => {
      built.next = skyEnvironment();
      const subScene = new THREE.Scene();
      await mount(
        <>
          {sky({ energyMultiplier: 1 })}
          {createPortal(sky({ energyMultiplier: 2 }), subScene)}
        </>
      );

      expect(bakes).toHaveLength(1);
    });

    it('builds one bake for a sky that reads lights at two exposures, as Godot keeps one radiance', async () => {
      const dispose = vi.fn();
      built.next = skyEnvironment(dispose);
      const camera = new THREE.PerspectiveCamera();
      const { scene, advanceFrames } = await mount(
        exposed(
          2,
          <>
            {sky({ sky: proceduralSky })}
            <directionalLight userData={skyLightUserData({ drawsInSky: true, energy: 2, size: 0 })} />
          </>
        )
      );
      for (const _frame of [1, 2, 3]) {
        fireSceneRender(scene, camera);
        drawAtExposure(scene, 3, () => fireSceneRender(scene, camera));
        await advanceFrames(1);
      }

      expect([bakes.length, dispose.mock.calls.length]).toEqual([1, 0]);
    });

    it('bakes a sky that holds no exposure once for every exposure', async () => {
      built.next = skyEnvironment();
      const { scene, advanceFrames } = await mount(exposed(2, sky()));
      drawAtExposure(scene, 3, () => fireSceneRender(scene, new THREE.PerspectiveCamera()));
      await advanceFrames(1);

      expect(bakes).toHaveLength(1);
    });

    it('keeps its bakes when a new exposure runs its effect again', async () => {
      const dispose = vi.fn();
      built.next = skyEnvironment(dispose);
      const { update, advanceFrames } = await mount(exposed(2, sky()));
      await update(exposed(5, sky()));
      await advanceFrames(1);

      expect(bakes).toHaveLength(1);
      expect(dispose).not.toHaveBeenCalled();
    });
  });
});

// A light change dirties a sky that reads lights (`sky.cpp:1105-1143`), and steps as `sky.cpp:1265-1369`.
describe('SkyLayer under a change of its lights', () => {
  const camera = new THREE.PerspectiveCamera();
  function LitSky({ sky, sun }: { sky: AuthoredSky; sun: [number, number, number] }) {
    return (
      <>
        <ShownSkyLayer sky={sky} rotation={NO_ROTATION} />
        <directionalLight
          position={sun}
          userData={skyLightUserData({ drawsInSky: true, energy: 1, size: 0 })}
        />
      </>
    );
  }
  /** `sky` under a sun that moves once its layers settle, and the steps of the renders that follow. */
  async function stepsAfterSunMoves(sky: AuthoredSky, renders: number) {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene, update, advanceFrames } = await mount(<LitSky sky={sky} sun={[1, 2, 3]} />);
    for (let render = 0; render < 10; render += 1) fireSceneRender(scene, camera);
    recorded.steps.length = 0;
    await update(<LitSky sky={sky} sun={[3, 2, 1]} />);
    await advanceFrames(1);
    for (let render = 0; render < renders; render += 1) fireSceneRender(scene, camera);
    return { ...recorded, scene };
  }

  /** Whether a sky holds its view back after each of `renders` renders that follow a move of the sun. */
  async function behindAfterSunMoves(renders: number) {
    built.next = recordedEnvironment().build;
    const mounted = await mount(<LitSky sky={proceduralSky} sun={[1, 2, 3]} />);
    for (let render = 0; render < 10; render += 1) fireSceneRender(mounted.scene, camera);
    await mounted.update(<LitSky sky={proceduralSky} sun={[3, 2, 1]} />);
    await mounted.advanceFrames(1);
    const behind = Array.from({ length: renders }, () => {
      fireSceneRender(mounted.scene, camera);
      return skiesBehindChange.isAwaiting(mounted.gl);
    });
    return { ...mounted, behind };
  }

  it('holds the view while an Incremental sky filters the layers of a moved sun', async () => {
    const { behind } = await behindAfterSunMoves(12);

    expect([behind[0], behind.at(-1)]).toEqual([true, false]);
  });

  /** Runs `draw` in each of `count` frames, whose `TIME` stands still. */
  function drawFrames(gl: THREE.WebGLRenderer, count: number, draw: () => void) {
    for (let frame = 1; frame <= count; frame += 1) {
      canvasShaderTime(gl).advance(frame, 0, 3600);
      draw();
    }
  }

  it('holds no view while each frame dirties the sky, as two views at two exposures do', async () => {
    built.next = recordedEnvironment().build;
    const { scene, gl } = await mount(exposed(2, <LitSky sky={proceduralSky} sun={[1, 2, 3]} />));
    drawFrames(gl, 5, () => {
      for (const exposure of [2, 4]) drawAtExposure(scene, exposure, () => fireSceneRender(scene, camera));
    });

    expect(skiesBehindChange.isAwaiting(gl)).toBe(false);
  });

  it('holds no view while an Unshaded view of one world dirties the sky another world shares', async () => {
    built.next = recordedEnvironment().build;
    const otherScene = new THREE.Scene();
    const litSky = <LitSky sky={proceduralSky} sun={[1, 2, 3]} />;
    const { scene, gl } = await mount(
      <>
        {litSky}
        {createPortal(litSky, otherScene)}
      </>
    );
    drawFrames(gl, 5, () => {
      drawInDebugMode(DebugDraw.UNSHADED, () => fireSceneRender(scene, camera));
      fireSceneRender(scene, camera);
      fireSceneRender(otherScene, camera);
    });

    expect(skiesBehindChange.isAwaiting(gl)).toBe(false);
  });

  it('holds the view of no renderer while two at other frames each dirty one sky in every frame', async () => {
    built.next = recordedEnvironment().build;
    const litSky = exposed(2, <LitSky sky={proceduralSky} sun={[1, 2, 3]} />);
    const mounted = [await mount(litSky), await mount(litSky)];
    drawFrames(mounted[1]!.gl, 9, () => {});
    for (let frame = 10; frame < 15; frame += 1) {
      for (const { scene, gl } of mounted) {
        canvasShaderTime(gl).advance(frame, 0, 3600);
        for (const exposure of [2, 4]) drawAtExposure(scene, exposure, () => fireSceneRender(scene, camera));
      }
    }

    expect(mounted.map(({ gl }) => skiesBehindChange.isAwaiting(gl))).toEqual([false, false]);
  });

  it('holds no view over an ALWAYS probe that sees other suns in each frame', async () => {
    built.next = recordedEnvironment().build;
    const { scene, gl } = await mount(
      <>
        <OwnEnvironment />
        <LitSky sky={proceduralSky} sun={[1, 2, 3]} />
      </>
    );
    drawFrames(gl, 5, () => {
      noteRealTimeProbes(scene, [2]);
      fireSceneRender(scene, camera);
    });

    expect(skiesBehindChange.isAwaiting(gl)).toBe(false);
  });

  it('holds the view once a change that came in each frame stops', async () => {
    built.next = recordedEnvironment().build;
    const { scene, gl } = await mount(exposed(2, <LitSky sky={proceduralSky} sun={[1, 2, 3]} />));
    let exposure = 2;
    drawFrames(gl, 5, () => drawAtExposure(scene, exposure++, () => fireSceneRender(scene, camera)));
    canvasShaderTime(gl).advance(6, 0, 3600);
    drawAtExposure(scene, exposure - 1, () => fireSceneRender(scene, camera));

    expect(skiesBehindChange.isAwaiting(gl)).toBe(true);
  });

  it('holds no view once the sky leaves (edge case)', async () => {
    const { gl, update } = await behindAfterSunMoves(1);

    await update(null);

    expect(skiesBehindChange.isAwaiting(gl)).toBe(false);
  });

  it('bakes layer 0 of an Incremental sky, then filters one more layer in each render', async () => {
    const { steps } = await stepsAfterSunMoves(proceduralSky, 3);

    expect(steps).toEqual(['layer 0', 'filter 1', 'filter 2']);
  });

  it('bakes every layer of a Quality sky in the render after the change', async () => {
    const { steps } = await stepsAfterSunMoves({ ...proceduralSky, processMode: 'quality' }, 3);

    expect(steps).toEqual(['every layer']);
  });

  it('names the texels of a Quality bake by its lights, their exposure and its energy', async () => {
    const { bakeKeys } = await stepsAfterSunMoves({ ...proceduralSky, processMode: 'quality' }, 1);

    expect(bakeKeys.at(-1)).toMatch(/@1\|1$/);
  });

  /** The light counts the bake drew in renders through cameras of `masks`, over suns on layers 1 and 2. */
  async function lightCountsSeenBy(
    masks: readonly number[],
    probeMasks: readonly number[] = [],
    ownWorld = (sky: AuthoredSky) => <OwnEnvironment sky={sky} />
  ) {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const sky: AuthoredSky = { ...proceduralSky, processMode: 'quality' };
    const mounted = await mount(
      <>
        {ownWorld(sky)}
        <ShownSkyLayer sky={sky} rotation={NO_ROTATION} />
        <directionalLight position={[1, 2, 3]} userData={visualLayersUserData(1)} />
        <directionalLight position={[3, 2, 1]} userData={visualLayersUserData(2)} />
      </>
    );
    const changes = ownEnvironmentChanges(mounted.scene);
    recorded.lightCounts.length = 0;
    noteRealTimeProbes(mounted.scene, probeMasks);
    const counts = masks.map((cullMask) => {
      const masked = new THREE.PerspectiveCamera();
      setCameraCullMask(masked, cullMask);
      fireSceneRender(mounted.scene, masked);
      return recorded.lightCounts.at(-1);
    });
    return { counts, shown: recorded.lightCounts, changes: ownEnvironmentChanges(mounted.scene) - changes };
  }

  it("draws the suns on each camera's cull mask", async () => {
    expect((await lightCountsSeenBy([1, 3, 0, 2])).counts).toEqual([1, 2, 0, 1]);
  });

  it('draws the suns of each probe in the capture renders that a view stands in for', async () => {
    expect((await lightCountsSeenBy([3], [2, 0, 3, 0])).shown).toEqual([1, 0, 2, 0, 2]);
  });

  it.each([
    {
      title: 'steps a sky that the world draws',
      steps: ['layer 0', 'filter 1', 'filter 2', 'filter 3', 'filter 4', 'filter 5', 'filter 6'],
      ownSky: () => proceduralSky,
    },
    { title: 'steps no sky that the world does not draw', steps: [], ownSky: () => panoramaSky },
  ])('$title in a view over a probe of other suns', async ({ steps, ownSky }) => {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene } = await mount(
      <>
        <OwnEnvironment sky={ownSky()} />
        <LitSky sky={proceduralSky} sun={[1, 2, 3]} />
      </>
    );
    for (let render = 0; render < 10; render += 1) fireSceneRender(scene, camera);
    recorded.steps.length = 0;
    noteRealTimeProbes(scene, [2]);
    fireSceneRender(scene, camera);

    expect(recorded.steps).toEqual(steps);
  });

  it("draws the probe's suns in a sky that the Environments of the world and the camera share", async () => {
    const ownWorld = (sky: AuthoredSky) => <OwnEnvironment sky={sky} environment={{}} />;
    expect((await lightCountsSeenBy([3], [2], ownWorld)).shown).toEqual([1, 2]);
  });

  it("draws only the camera's suns in a sky that the world does not draw", async () => {
    const ownWorld = () => <OwnEnvironment environment={{}} />;
    expect((await lightCountsSeenBy([1], [0], ownWorld)).shown).toEqual([1]);
  });

  it('asks no probe to capture again for two cameras of other masks over still suns', async () => {
    expect((await lightCountsSeenBy([1, 3, 1, 3])).changes).toBe(0);
  });

  it('builds no new bake for the change', async () => {
    await stepsAfterSunMoves(proceduralSky, 3);

    expect(bakes).toHaveLength(1);
  });

  it('shows the moved sun to the bake before the render that bakes it', async () => {
    const { lightDirections } = await stepsAfterSunMoves(proceduralSky, 1);

    expect(lightDirections.at(-1)?.toArray()).toEqual(new THREE.Vector3(3, 2, 1).normalize().toArray());
  });

  it('bakes again in its first render a radiance whose sun moved after its build', async () => {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene, update, advanceFrames } = await mount(<LitSky sky={proceduralSky} sun={[1, 2, 3]} />);
    await update(<LitSky sky={proceduralSky} sun={[3, 2, 1]} />);
    await advanceFrames(1);

    fireSceneRender(scene, camera);

    expect(recorded.steps).toEqual(['every layer']);
  });

  it('notes a change of its Environment for the probes when the moved sun bakes', async () => {
    built.next = recordedEnvironment().build;
    const ownLitSky = (sun: [number, number, number]) => (
      <>
        <OwnEnvironment />
        <LitSky sky={proceduralSky} sun={sun} />
      </>
    );
    const { scene, update, advanceFrames } = await mount(ownLitSky([1, 2, 3]));
    for (let render = 0; render < 10; render += 1) fireSceneRender(scene, camera);
    const changes = ownEnvironmentChanges(scene);
    await update(ownLitSky([3, 2, 1]));
    await advanceFrames(1);

    fireSceneRender(scene, camera);

    expect(ownEnvironmentChanges(scene)).toBeGreaterThan(changes);
  });

  /** The changes noted in 3 rounds of renders through cameras of `masks`, after a layer 2 sun moves. */
  async function changesAfterSunMoves(...masks: number[]): Promise<number> {
    built.next = recordedEnvironment().build;
    const sky: AuthoredSky = { ...proceduralSky, processMode: 'quality' };
    const layeredSun = (sun: [number, number, number]) => (
      <>
        <OwnEnvironment />
        <ShownSkyLayer sky={sky} rotation={NO_ROTATION} />
        <directionalLight position={sun} userData={visualLayersUserData(2)} />
      </>
    );
    const views = masks.map((cullMask) => {
      const view = new THREE.PerspectiveCamera();
      setCameraCullMask(view, cullMask);
      return view;
    });
    const { scene, update, advanceFrames } = await mount(layeredSun([1, 2, 3]));
    const renderRounds = (rounds: number) => {
      for (let round = 0; round < rounds; round += 1) for (const view of views) fireSceneRender(scene, view);
    };
    renderRounds(10);
    const changes = ownEnvironmentChanges(scene);
    await update(layeredSun([3, 2, 1]));
    await advanceFrames(1);
    renderRounds(3);
    return ownEnvironmentChanges(scene) - changes;
  }

  it('notes a change of its Environment for a moved sun that no view sees, which a probe can see', async () => {
    expect(await changesAfterSunMoves(1)).toBe(1);
  });

  it('notes the change again once the view that sees the moved sun bakes it', async () => {
    expect(await changesAfterSunMoves(1, 2)).toBe(2);
  });

  it('notes no change for a view that leaves the sun out once another view noted it', async () => {
    expect(await changesAfterSunMoves(2, 1)).toBe(1);
  });

  // The exposure scales the light energies, so a render at another exposure dirties the sky (`sky.cpp:1086`).
  it('bakes layer 0 in place at the exposure of a render that changes the exposure alone', async () => {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene } = await mount(exposed(2, <LitSky sky={proceduralSky} sun={[1, 2, 3]} />));
    for (let render = 0; render < 10; render += 1) fireSceneRender(scene, camera);
    recorded.steps.length = 0;

    drawAtExposure(scene, 4, () => fireSceneRender(scene, camera));

    expect([recorded.steps, recorded.lightEnergies.at(-1), recorded.bakeEnergies.at(-1)]).toEqual([
      ['layer 0'],
      4,
      4,
    ]);
  });

  it("bakes again in its first render at that render's energy, when the build held another exposure", async () => {
    const recorded = recordedEnvironment();
    built.next = recorded.build;
    const { scene } = await mount(exposed(2, <LitSky sky={proceduralSky} sun={[1, 2, 3]} />));

    drawAtExposure(scene, 4, () => fireSceneRender(scene, camera));

    expect([recorded.steps, recorded.bakeEnergies]).toEqual([['every layer'], [4]]);
  });

  describe('whose bake throws', () => {
    /** The steps of `renders` renders of `scene` that follow one whose step in place throws. */
    function stepsAfterThrow(
      scene: THREE.Scene,
      { failNextStep, steps }: ReturnType<typeof recordedEnvironment>,
      renders: number
    ): string[] {
      failNextStep();
      expect(() => fireSceneRender(scene, camera)).toThrow('context lost');
      steps.length = 0;
      for (let render = 0; render < renders; render += 1) fireSceneRender(scene, camera);
      return steps;
    }

    it('bakes layer 0 of an Incremental sky again in the next render', async () => {
      const recorded = await stepsAfterSunMoves(proceduralSky, 0);

      expect(stepsAfterThrow(recorded.scene, recorded, 2)).toEqual(['layer 0', 'filter 1']);
    });

    it('filters the same layer again in the next render', async () => {
      const recorded = await stepsAfterSunMoves(proceduralSky, 1);

      expect(stepsAfterThrow(recorded.scene, recorded, 2)).toEqual(['filter 1', 'filter 2']);
    });

    it('bakes every layer of a Quality sky again in the next render', async () => {
      const recorded = await stepsAfterSunMoves({ ...proceduralSky, processMode: 'quality' }, 0);

      expect(stepsAfterThrow(recorded.scene, recorded, 2)).toEqual(['every layer']);
    });

    it('bakes a radiance whose sun moved after its build again, when the first render throws', async () => {
      const recorded = recordedEnvironment();
      built.next = recorded.build;
      const { scene, update, advanceFrames } = await mount(<LitSky sky={proceduralSky} sun={[1, 2, 3]} />);
      await update(<LitSky sky={proceduralSky} sun={[3, 2, 1]} />);
      await advanceFrames(1);

      expect(stepsAfterThrow(scene, recorded, 1)).toEqual(['every layer']);
    });

    it('bakes again for a sun that moves back to where the layers last held it', async () => {
      const recorded = recordedEnvironment();
      built.next = recorded.build;
      const sky: AuthoredSky = { ...proceduralSky, processMode: 'quality' };
      const { scene, update, advanceFrames } = await mount(<LitSky sky={sky} sun={[1, 2, 3]} />);
      fireSceneRender(scene, camera);
      await update(<LitSky sky={sky} sun={[3, 2, 1]} />);
      await advanceFrames(1);
      stepsAfterThrow(scene, recorded, 0);
      await update(<LitSky sky={sky} sun={[1, 2, 3]} />);
      await advanceFrames(1);

      fireSceneRender(scene, camera);

      expect(recorded.steps).toEqual(['every layer']);
    });
  });

  it('steps nothing for a sky that reads no lights (edge case)', async () => {
    const { steps } = await stepsAfterSunMoves(panoramaSky, 3);

    expect(steps).toEqual([]);
  });
});

/** An environment that records each step of its bake in place and each light list it is shown. */
function recordedEnvironment() {
  const steps: string[] = [];
  const lightCounts: number[] = [];
  const lightDirections: THREE.Vector3[] = [];
  /** The energy of the first light each time the lights are shown. */
  const lightEnergies: number[] = [];
  /** The energy each bake in place is read at. */
  const bakeEnergies: number[] = [];
  /** The texel key each full bake in place names. */
  const bakeKeys: (string | undefined)[] = [];
  let isNextStepFailing = false;
  const record = (step: string) => {
    if (isNextStepFailing) {
      isNextStepFailing = false;
      throw new Error('context lost');
    }
    steps.push(step);
  };
  const build = (gl: THREE.WebGLRenderer): SkyEnvironment => ({
    ...skyEnvironment()(gl),
    setLights: (lights) => {
      lightCounts.push(lights.length);
      if (lights[0]) lightDirections.push(lights[0].direction.clone());
      if (lights[0]) lightEnergies.push(lights[0].energy);
    },
    radianceInPlace: {
      bakeAgain: (_position, energy, key) => {
        record('every layer');
        bakeEnergies.push(energy);
        bakeKeys.push(key);
      },
      bakeFirstLayerAgain: (_position, energy) => {
        record('layer 0');
        bakeEnergies.push(energy);
      },
      filterLayer: (layer) => record(`filter ${layer}`),
    },
  });
  /** Makes the next step of the bake in place throw. */
  const failNextStep = () => void (isNextStepFailing = true);
  return { build, steps, failNextStep, lightCounts, lightDirections, lightEnergies, bakeEnergies, bakeKeys };
}

/** Names an Environment that draws `sky` the world's own, as a probe captures with. */
function OwnEnvironment({ sky = proceduralSky, environment = ENVIRONMENT }) {
  useOwnEnvironment(environment, sky);
  return null;
}

describe('<SkyLayer> over a tiled sampler', () => {
  const panorama = () => new THREE.DataTexture(new Uint8Array(32), 4, 2);

  it('uploads the actual filtered view and waits for all its rows before baking', async () => {
    const source = panorama();
    loaded.textures = { source_panorama: source };
    const { pending, wrapper: Uploads } = fakeTiledUploads();
    const mounted = await mount(
      <Uploads>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
      </Uploads>
    );
    expect(bakes).toHaveLength(0);
    expect(pending).toHaveLength(1);
    const view = pending[0]!.texture;
    expect(view).not.toBe(source);
    expect(view.image).toBe(source.image);
    expect(view.magFilter).toBe(THREE.LinearFilter);
    await ReactThreeTestRenderer.act(async () => {
      pending[0]!.finish(true);
    });
    expect(lastBake()?.textures?.source_panorama).toBe(source);
    await mounted.advanceFrames(2);
    expect(pending).toHaveLength(1);
  });

  it('cancels a replaced upload and bakes only the edited source', async () => {
    loaded.textures = { source_panorama: panorama() };
    const { pending, wrapper: Uploads } = fakeTiledUploads();
    const render = () => (
      <Uploads>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
      </Uploads>
    );
    const mounted = await mount(render());
    expect(pending).toHaveLength(1);
    const disposed = vi.fn();
    pending[0]!.texture.addEventListener('dispose', disposed);
    const changed = panorama();
    loaded.textures = { source_panorama: changed };
    await mounted.update(render());
    expect(pending[0]!.cancelled).toBe(true);
    expect(disposed).toHaveBeenCalledOnce();
    expect(pending).toHaveLength(2);
    expect(pending[1]!.texture.image).toBe(changed.image);
    await ReactThreeTestRenderer.act(async () => {
      pending[0]!.finish(true);
    });
    expect(bakes).toHaveLength(0);
    await ReactThreeTestRenderer.act(async () => {
      pending[1]!.finish(true);
    });
    expect(bakes).toHaveLength(1);
    expect(lastBake()?.textures?.source_panorama).toBe(changed);
    await mounted.update(null);
    expect(pending[1]!.cancelled).toBe(true);
  });

  it('keeps a small texture on the direct path', async () => {
    const source = panorama();
    source.name = 'small';
    loaded.textures = { source_panorama: source };
    const { pending, wrapper: Uploads } = fakeTiledUploads();
    await mount(
      <Uploads>
        <ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />
      </Uploads>
    );
    expect(pending).toHaveLength(0);
    expect(lastBake()?.textures?.source_panorama).toBe(source);
  });
});

describe('<SkyLayer> over a live texture', () => {
  it('bakes nothing until the pass has drawn the target', async () => {
    loaded.textures = { source_panorama: publishedCanvasTarget(8, 4) };
    await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    expect(bakes).toHaveLength(0);
  });

  it('bakes once the pass draws the target', async () => {
    const panorama = publishedCanvasTarget(8, 4);
    loaded.textures = { source_panorama: panorama };
    const mounted = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    noteLiveTargetDrawn(panorama);
    await mounted.advanceFrames(1);
    expect(bakes.map((bake) => bake.textures?.source_panorama)).toEqual([panorama]);
  });

  it('bakes no more on later draws of the target, as the background samples the target itself', async () => {
    built.next = skyEnvironment();
    const panorama = publishedCanvasTarget(8, 4);
    loaded.textures = { source_panorama: panorama };
    noteLiveTargetDrawn(panorama);
    const mounted = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    noteLiveTargetDrawn(panorama);
    await mounted.advanceFrames(1);
    expect(bakes).toHaveLength(1);
  });

  it('bakes again at once, with no frame without a sky, when another texture arrives after the draw', async () => {
    built.next = skyEnvironment();
    const panorama = publishedCanvasTarget(8, 4);
    loaded.textures = { source_panorama: panorama };
    noteLiveTargetDrawn(panorama);
    const mounted = await mount(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    await mounted.advanceFrames(1);
    built.next = skyEnvironment();
    loaded.textures = { source_panorama: panorama, other: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
    await mounted.update(<ShownSkyLayer sky={panoramaSky} rotation={NO_ROTATION} />);
    expect(bakes).toHaveLength(2);
  });
});
