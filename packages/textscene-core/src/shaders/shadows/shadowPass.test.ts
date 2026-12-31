import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { testRenderer } from '../../testing/recordingWebGL';
import { registerNodesHandler } from '../pipeline/nodeObject';
import { VolumetricFogProcess } from '../fog/volumetric/volumetricFogProcess';
import { sceneLights } from './directional/lightLists';
import { fitScenePositionalShadows } from './positional/fitScenePositionalShadows';
import { ViewportShadowAtlas } from './positional/viewportShadowAtlas';
import { declarePositionalShadow } from './declareGodotShadows';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AtlasOmniShadow } from './positional/atlasOmniShadow';
import { OmniShadowCopy } from './positional/omniShadowCopy';
import { installShadowPass, readShadowMaps } from './shadowPass';
import { installPreviewerShadowPass } from '../../r3f/previewerShadowPass';
import { canvasShaderTime } from '../../r3f/shaderTime/canvasShaderTime';
import {
  holdPositionalShadowAtlas,
  positionalColourRead,
  positionalShadowAtlas,
  releasePositionalShadowAtlas,
} from './positional/shadowAtlasTarget';
import { AtlasAreaShadow, type AreaShadowLight } from './positional/atlasAreaShadow';
import { CLASSIC_ATLAS_DEPTHS } from '../../r3f/positionalShadow/atlasDepthMaterials';
import { AtlasSpotShadow } from './positional/atlasSpotShadow';
import { SplitSunLight } from './directional/splitSun';
import { ENGINE_DRAW_FLAG } from '../pipeline/engineDraw';
import { setAtlasRead } from '../pipeline/unlitMaterials';
import {
  profiledRendererMembers,
  profiledWindow,
  stepCpuMs,
  timingsOf,
} from '../../r3f/frameProfile/frameProfile.testkit';

beforeEach(() => {
  const view = {};
  holdPositionalShadowAtlas(view, 4096);
  onTestFinished(() => releasePositionalShadowAtlas(view));
});

/** A stand-in for three's renderer, which happy-dom cannot run: the shadow pass and target the pass reads. */
function fakeRenderer(): { renderer: THREE.WebGLRenderer; threePass: ReturnType<typeof vi.fn> } {
  const threePass = vi.fn();
  const target = new THREE.WebGLRenderTarget(64, 48);
  const renderer = {
    ...profiledRendererMembers(),
    domElement: document.createElement('canvas'),
    shadowMap: {
      enabled: true,
      autoUpdate: true,
      needsUpdate: false,
      // A copy: the atlas pass reuses its light arrays once three's pass returns.
      render: (lights: THREE.Light[], ...rest: unknown[]) => threePass([...lights], ...rest),
    },
    getRenderTarget: vi.fn(() => target),
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: vi.fn(),
    initRenderTarget: vi.fn(),
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(955, 756),
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, threePass };
}

/** Runs a pass as three updates, binds, clears and draws each map: the clears, and each draw's scissor. */
function clearingPass(lights: THREE.Light[], externalList?: THREE.WebGLRenderList) {
  const { renderer, threePass } = fakeRenderer();
  let bound: THREE.RenderTarget | null = null;
  let isScissored = false;
  vi.mocked(renderer.getRenderTarget).mockImplementation(() => bound as THREE.WebGLRenderTarget | null);
  const cleared: (THREE.RenderTarget | null)[] = [];
  const drawsScissored: boolean[] = [];
  const colours: boolean[] = [];
  renderer.clear = (colour = true) => {
    cleared.push(bound);
    colours.push(colour);
  };
  const writeMask = { setMask: () => undefined };
  (renderer as { state: unknown }).state = {
    setScissorTest: (on: boolean) => (isScissored = on),
    buffers: { color: writeMask, depth: writeMask },
  };
  threePass.mockImplementation((drawn: THREE.Light[]) => {
    for (const light of drawn) {
      const { shadow } = light as THREE.Light & { shadow: THREE.LightShadow };
      if (!shadow.autoUpdate && !shadow.needsUpdate) continue;
      shadow.updateMatrices(light);
      bound = shadow.map;
      isScissored = shadow.map!.scissorTest;
      renderer.clear();
      drawsScissored.push(isScissored);
      shadow.needsUpdate = false;
    }
  });
  if (externalList) {
    (renderer as { renderLists: unknown }).renderLists = { get: () => externalList };
    installShadowPass(renderer);
    renderer.renderLists.get(SCENE, 0);
  } else installPreviewerShadowPass(renderer);
  runPass(renderer, lights);
  return { cleared, colours, drawsScissored };
}

/** An omni light that holds a slot in the atlas, or none. */
function omniLight(hasSlot = true): THREE.PointLight {
  const light = new THREE.PointLight();
  const shadow = new AtlasOmniShadow();
  shadow.fitCube(256);
  shadow.slot = hasSlot ? { x: 0, y: 0, size: 512, paraboloidStep: [1, 0] } : null;
  light.shadow = shadow;
  light.updateMatrixWorld();
  return light;
}

/** An area light that holds a slot in the atlas, or none. */
function areaLight(hasSlot = true): AreaShadowLight {
  const light = new THREE.RectAreaLight() as AreaShadowLight;
  light.shadow = new AtlasAreaShadow();
  light.shadow.place(hasSlot ? { x: 0, y: 0, size: 512, paraboloidStep: null } : null);
  return light;
}

/** A spot light that holds a slot in the atlas, or none. */
function spotLight(hasSlot = true): THREE.SpotLight {
  const light = new THREE.SpotLight();
  light.shadow = new AtlasSpotShadow();
  (light.shadow as AtlasSpotShadow).place(hasSlot ? { x: 512, y: 0, size: 512, paraboloidStep: null } : null);
  return light;
}

/** The scene every reader below reads, unless a test renders another. */
const SCENE = new THREE.Scene();

const runPass = (renderer: THREE.WebGLRenderer, lights: THREE.Light[], scene: THREE.Scene = SCENE) =>
  renderer.shadowMap.render(lights, scene, new THREE.PerspectiveCamera());

function listedScene(renderer: THREE.WebGLRenderer, reads: boolean, depth = 0): THREE.Scene {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  setAtlasRead(mesh.material, reads ? 'raw' : 'compare');
  scene.add(mesh);
  renderer.renderLists.get(scene, depth).unshift(mesh, mesh.geometry, mesh.material, 0, 0, null);
  return scene;
}

describe('installShadowPass', () => {
  it('skips both atlases for an unlit pass in a standalone app', () => {
    const { cleared } = clearingPass(
      [new SplitSunLight(), spotLight()],
      listOf(new THREE.MeshNormalMaterial())
    );
    expect(cleared).toEqual([]);
  });

  it('keeps the colour copy for a standalone app that supplies its own light rows', () => {
    const light = spotLight();
    declarePositionalShadow(light, { shadow_enabled: true });
    const { colours } = clearingPass([light], listOf(new THREE.MeshStandardMaterial()));
    expect(colours).toEqual([true]);
  });

  it('keeps external reads when a listed install follows the default install', async () => {
    const { renderer } = await testRenderer();
    const view = {};
    holdPositionalShadowAtlas(view, 2048);
    onTestFinished(() => releasePositionalShadowAtlas(view));
    const scene = new THREE.Scene();
    const light = spotLight();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(light, mesh);
    installShadowPass(renderer, 'listed');
    const list = renderer.renderLists.get(scene, 0);
    list.unshift(mesh, mesh.geometry, mesh.material, 0, 0, null);
    runPass(renderer, [light], scene);
    expect(positionalColourRead()).toBe(false);

    installShadowPass(renderer);
    runPass(renderer, [light], scene);
    expect(positionalColourRead()).toBe(true);

    holdPositionalShadowAtlas(view, 2048);
    installShadowPass(renderer, 'listed');
    runPass(renderer, [light], scene);
    expect(positionalColourRead()).toBe(true);
  });

  it('keeps both raw atlases for the shader package fog pass, even without a lit surface', () => {
    const fog = new VolumetricFogProcess();
    const pass = fog.createPass(() => {
      throw new Error('The shadow pass should only prepare the maps');
    });
    try {
      const list = listOf(pass.mesh.material);
      list.opaque[0]!.object = pass.mesh;
      const { colours } = clearingPass([new SplitSunLight(), spotLight()], list);
      expect(colours).toEqual([true, true]);
    } finally {
      pass.dispose();
      fog.dispose();
    }
  });

  it.each([true, false])('keeps the outer view’s raw read at %s during a nested render', async (raw) => {
    const { renderer } = await testRenderer();
    installShadowPass(renderer, 'listed');
    const view = {};
    holdPositionalShadowAtlas(view, 2048);
    onTestFinished(() => releasePositionalShadowAtlas(view));
    const light = spotLight();
    const outer = listedScene(renderer, raw);
    const inner = listedScene(renderer, !raw, 1);
    const reads: boolean[] = [];
    const stop = readShadowMaps(renderer, outer, () => {
      reads.push(positionalColourRead());
      runPass(renderer, [light], inner);
      reads.push(positionalColourRead());
    });
    onTestFinished(stop);
    runPass(renderer, [light], outer);
    expect(reads).toEqual([raw, raw]);
    expect(positionalColourRead()).toBe(raw);
  });

  it('keeps a late shadow reader active when a second renderer draws between canvas frames', async () => {
    const { renderer: a } = await testRenderer();
    const { renderer: b } = await testRenderer();
    installPreviewerShadowPass(a);
    installPreviewerShadowPass(b);
    const late = {};
    const early = {};
    const other = {};
    for (const view of [late, early, other]) onTestFinished(() => releasePositionalShadowAtlas(view));
    const light = spotLight();
    const clock = canvasShaderTime(a);
    clock.advance(1, 0, 3600);
    clock.advance(2, 0, 3600);
    holdPositionalShadowAtlas(late, 4096);
    const target = positionalShadowAtlas();
    runPass(a, [light], listedScene(a, true));
    expect(positionalColourRead()).toBe(true);

    canvasShaderTime(b).advance(1, 0, 3600);
    holdPositionalShadowAtlas(other, 4096);
    expect(positionalShadowAtlas()).toBe(target);
    runPass(b, [light], listedScene(b, false));
    expect(positionalColourRead()).toBe(false);

    const scene = listedScene(a, false);
    clock.advance(3, 0, 3600);
    holdPositionalShadowAtlas(early, 4096);
    expect(positionalShadowAtlas()).toBe(target);
    runPass(a, [light], scene);
    expect(positionalColourRead()).toBe(true);
    clock.advance(4, 0, 3600);
    holdPositionalShadowAtlas(early, 4096);
    runPass(a, [light], scene);
    expect(positionalColourRead()).toBe(false);
  });

  it('refills a kept colour slot after three replaces the shadow map on context restore', () => {
    const { renderer } = fakeRenderer();
    const next = fakeRenderer();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
    camera.position.z = 10;
    const light = new THREE.SpotLight();
    declarePositionalShadow(light, { shadow_enabled: true, light_size: 0.5, spot_range: 6 });
    scene.add(light);
    const atlas = new ViewportShadowAtlas({ size: 1024, quadrantShadows: [16, 16, 4, 4] });
    registerNodesHandler(renderer, new WebGLNodesHandler());
    installPreviewerShadowPass(renderer);
    let frame = 0;
    function requestsSlot() {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      fitScenePositionalShadows(sceneLights(scene), camera, atlas, ++frame * 16, true);
      renderer.shadowMap.render([light], scene, camera);
      const requested = light.shadow.needsUpdate;
      // Three consumes the request when it draws the map (r187 WebGLShadowMap.js).
      light.shadow.needsUpdate = false;
      return requested;
    }
    try {
      expect(requestsSlot()).toBe(true);
      requestsSlot();
      expect(requestsSlot()).toBe(false);
      renderer.shadowMap = next.renderer.shadowMap;
      renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
      expect(requestsSlot()).toBe(true);
      requestsSlot();
      expect(requestsSlot()).toBe(false);
    } finally {
      atlas.dispose();
    }
  });

  it('allocates the positional atlas before three’s pass, so a program samples it with no slot drawn', () => {
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    renderer.shadowMap.render([], new THREE.Scene(), new THREE.PerspectiveCamera());
    expect(renderer.initRenderTarget).toHaveBeenCalledWith(positionalShadowAtlas());
    expect(vi.mocked(renderer.initRenderTarget).mock.invocationCallOrder[0]).toBeLessThan(
      threePass.mock.invocationCallOrder[0]!
    );
  });

  it('binds the render’s own target again after it allocates the atlas', () => {
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    renderer.shadowMap.render([], new THREE.Scene(), new THREE.PerspectiveCamera());
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(renderer.getRenderTarget(), 0, 0);
    expect(vi.mocked(renderer.setRenderTarget).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(renderer.initRenderTarget).mock.invocationCallOrder[0]!
    );
  });

  it('restores the render’s target only on the pass that builds the atlas (edge case)', () => {
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    runPass(renderer, []);
    runPass(renderer, []);
    expect(renderer.setRenderTarget).toHaveBeenCalledTimes(1);
  });

  it('allocates the atlas in the next pass when an allocation throws (error case)', () => {
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    vi.mocked(renderer.initRenderTarget).mockImplementationOnce(() => {
      throw new Error('context lost');
    });
    expect(() => runPass(renderer, [])).toThrow('context lost');
    runPass(renderer, []);
    expect(renderer.initRenderTarget).toHaveBeenCalledTimes(2);
  });

  it('builds the atlas again once it is resized (edge case)', async () => {
    vi.resetModules();
    const pass = await import('./shadowPass');
    const atlasTarget = await import('./positional/shadowAtlasTarget');
    const { renderer } = fakeRenderer();
    pass.installShadowPass(renderer);
    runPass(renderer, []);
    const holder = {};
    atlasTarget.holdPositionalShadowAtlas(holder, atlasTarget.positionalShadowAtlas().width * 2);
    runPass(renderer, []);
    atlasTarget.releasePositionalShadowAtlas(holder);
    expect(renderer.initRenderTarget).toHaveBeenCalledTimes(2);
  });

  it('adds no listener to the atlas when it loads again (edge case)', async () => {
    const addListener = vi.spyOn(THREE.EventDispatcher.prototype, 'addEventListener');
    vi.resetModules();
    await import('./shadowPass');
    expect(addListener.mock.calls.filter(([type]) => type === 'dispose')).toEqual([]);
    addListener.mockRestore();
  });

  it('runs three’s pass, then copies each omni light that holds a slot', () => {
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => {});
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    const [held, unheld] = [omniLight(), omniLight(false)];
    const spot = new THREE.SpotLight();
    runPass(renderer, [held, unheld, spot]);
    expect(threePass).toHaveBeenCalledOnce();
    expect(copy.mock.calls.map(([, light]) => light)).toEqual([held]);
    copy.mockRestore();
  });

  it('copies nothing that three’s pass did not draw (edge case)', () => {
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => {});
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    const light = omniLight();
    light.shadow.autoUpdate = false;
    runPass(renderer, [light]);
    renderer.shadowMap.enabled = false;
    runPass(renderer, [omniLight()]);
    expect(copy).not.toHaveBeenCalled();
    copy.mockRestore();
  });

  it('draws each area light that holds a slot with three’s pass again, before the omni copies', () => {
    const order: string[] = [];
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => order.push('copy'));
    const { renderer, threePass } = fakeRenderer();
    threePass.mockImplementation((lights: THREE.Light[]) =>
      order.push(lights.length === 1 ? 'area' : 'three')
    );
    installPreviewerShadowPass(renderer);
    const [held, unheld] = [areaLight(), areaLight(false)];
    runPass(renderer, [omniLight(), held, unheld]);
    expect(order).toEqual(['three', 'area', 'copy']);
    expect(threePass.mock.calls[1]![0]).toEqual([held]);
    copy.mockRestore();
  });

  it('draws each spot light that holds a slot with three’s pass again, before the area lights', () => {
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    const [held, unheld, area] = [spotLight(), spotLight(false), areaLight()];
    runPass(renderer, [held, unheld, area]);
    expect(threePass.mock.calls.map(([lights]) => lights)).toEqual([[held, unheld, area], [held], [area]]);
  });

  it('draws the flattening split suns, then the other split suns, then the spot lights, before the area lights', () => {
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    const [spot, sun, area] = [spotLight(), new SplitSunLight(), areaLight()];
    const unflattened = new SplitSunLight();
    unflattened.shadow.flattensNearCasters = false;
    runPass(renderer, [sun, spot, unflattened, area]);
    expect(threePass.mock.calls.map(([lights]) => lights)).toEqual([
      [sun, spot, unflattened, area],
      [sun],
      [unflattened],
      [spot],
      [area],
    ]);
    expect(sun.shadow.needsUpdate).toBe(true);
  });

  it('clears the sun atlas once in a pass that draws two suns, so the second keeps the first', () => {
    const [first, second] = [new SplitSunLight(), new SplitSunLight()];
    const { cleared } = clearingPass([first, second]);
    expect(cleared).toEqual([first.shadow.map]);
  });

  it('keeps each sun’s draws scissored to its share after the one whole clear', () => {
    const { drawsScissored } = clearingPass([new SplitSunLight(), new SplitSunLight()]);
    expect(drawsScissored).toEqual([true, true]);
  });

  it('keeps each spot light’s draws scissored to its slot after the one whole clear', () => {
    const { drawsScissored } = clearingPass([spotLight(), spotLight()]);
    expect(drawsScissored).toEqual([true, true]);
  });

  it('clears the positional atlas once in a pass that draws two spot lights', () => {
    const { cleared } = clearingPass([spotLight(), spotLight()]);
    expect(cleared).toEqual([positionalShadowAtlas()]);
  });

  it('clears each spot light’s slot while an omni light keeps an earlier pass’s slot (edge case)', () => {
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => {});
    const kept = omniLight();
    kept.shadow.autoUpdate = false;
    const { cleared } = clearingPass([kept, spotLight(), spotLight()]);
    expect(cleared).toEqual([positionalShadowAtlas(), positionalShadowAtlas()]);
    copy.mockRestore();
  });

  it('draws a split sun’s casters flattened onto the box, as a pancake size does (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    const scene = new THREE.Scene();
    const caster = new THREE.Mesh();
    caster.castShadow = true;
    scene.add(caster);
    const worn: unknown[] = [];
    threePass.mockImplementation(() => worn.push(caster.customDepthMaterial));
    installPreviewerShadowPass(renderer);
    runPass(renderer, [new SplitSunLight()], scene);
    expect(worn[1]).toBe(CLASSIC_ATLAS_DEPTHS.flattenedSun);
  });

  it('draws the casters of a split sun with no pancake size unflattened (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    const scene = new THREE.Scene();
    const caster = new THREE.Mesh();
    caster.castShadow = true;
    scene.add(caster);
    const worn: unknown[] = [];
    threePass.mockImplementation(() => worn.push(caster.customDepthMaterial));
    installPreviewerShadowPass(renderer);
    const sun = new SplitSunLight();
    sun.shadow.flattensNearCasters = false;
    runPass(renderer, [sun], scene);
    expect(worn[1]).not.toBe(CLASSIC_ATLAS_DEPTHS.flattenedSun);
    expect(worn[1]).toBe(CLASSIC_ATLAS_DEPTHS.sun);
  });

  it('draws a spot light’s casters with the atlas’s depth, which writes the colour (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    const scene = new THREE.Scene();
    const caster = new THREE.Mesh();
    caster.castShadow = true;
    scene.add(caster);
    const worn: unknown[] = [];
    threePass.mockImplementation(() => worn.push(caster.customDepthMaterial));
    installPreviewerShadowPass(renderer);
    runPass(renderer, [spotLight()], scene);
    expect(worn[0]).toBeUndefined();
    expect(worn[1]).toBe(CLASSIC_ATLAS_DEPTHS.spot);
    expect(caster.customDepthMaterial).toBeUndefined();
  });

  it('asks three’s pass to draw the area light, which three’s first call left alone', () => {
    const { renderer, threePass } = fakeRenderer();
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    const light = areaLight();
    const asked: boolean[] = [];
    threePass.mockImplementation(() => {
      asked.push(renderer.shadowMap.needsUpdate && light.shadow.needsUpdate);
      renderer.shadowMap.needsUpdate = false;
    });
    installPreviewerShadowPass(renderer);
    runPass(renderer, [light]);
    expect(asked).toEqual([false, true]);
  });

  it('draws the casters with the paraboloid’s depth, and gives each its own back (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    const scene = new THREE.Scene();
    const [caster, ownDepth, plain] = [new THREE.Mesh(), new THREE.MeshDepthMaterial(), new THREE.Mesh()];
    caster.castShadow = plain.castShadow = true;
    caster.customDepthMaterial = ownDepth;
    scene.add(caster, plain);
    const worn: unknown[] = [];
    threePass.mockImplementation(() => worn.push(caster.customDepthMaterial, plain.customDepthMaterial));
    installPreviewerShadowPass(renderer);
    runPass(renderer, [areaLight()], scene);
    expect(worn.slice(0, 2)).toEqual([ownDepth, undefined]);
    expect(worn.slice(2).map((depth) => depth === CLASSIC_ATLAS_DEPTHS.paraboloid)).toEqual([true, true]);
    expect(caster.customDepthMaterial).toBe(ownDepth);
    expect(plain.customDepthMaterial).toBeUndefined();
  });

  it('draws no area light when three’s pass draws nothing (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    renderer.shadowMap.autoUpdate = false;
    installPreviewerShadowPass(renderer);
    runPass(renderer, [areaLight()]);
    expect(threePass).toHaveBeenCalledOnce();
  });

  it('wraps a renderer’s pass once, however often it is installed (error case)', () => {
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => {});
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    installPreviewerShadowPass(renderer);
    runPass(renderer, [omniLight()]);
    expect(threePass).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledOnce();
    copy.mockRestore();
  });
});

/** A render list of `materials`, each on a mesh in a scene, as three's render fills it. */
function listOf(...materials: THREE.Material[]): THREE.WebGLRenderList {
  const parent = new THREE.Object3D();
  const items = materials.map((material) => {
    const object = new THREE.Mesh(new THREE.BufferGeometry(), material);
    parent.add(object);
    return { object, material } as unknown as THREE.RenderItem;
  });
  return { opaque: items, transmissive: [], transparent: [] } as unknown as THREE.WebGLRenderList;
}

/** Runs a pass of a render whose list three took as `list`, as three takes it before its pass. */
function runListedPass(lights: THREE.Light[], list: THREE.WebGLRenderList, scene: THREE.Scene = SCENE) {
  const { renderer, threePass } = fakeRenderer();
  (renderer as { renderLists: unknown }).renderLists = { get: () => list };
  installPreviewerShadowPass(renderer);
  renderer.renderLists.get(scene, 0);
  runPass(renderer, lights, scene);
  return { renderer, threePass };
}

describe('the shadow pass of a render that reads no light', () => {
  it('draws no map when every surface the render draws is unshaded, as none reads it', () => {
    const { threePass } = runListedPass(
      [new THREE.DirectionalLight()],
      listOf(new THREE.MeshBasicMaterial())
    );
    expect(threePass).not.toHaveBeenCalled();
  });

  it('draws the maps when one surface reads light', () => {
    const list = listOf(new THREE.MeshBasicMaterial(), new THREE.MeshStandardMaterial());
    expect(runListedPass([new THREE.DirectionalLight()], list).threePass).toHaveBeenCalledOnce();
  });

  it('draws the maps when a lit surface draws in the alpha pass (edge case)', () => {
    const list = listOf(new THREE.MeshBasicMaterial());
    (list as { transparent: unknown }).transparent = listOf(new THREE.MeshStandardMaterial()).opaque;
    expect(runListedPass([new THREE.DirectionalLight()], list).threePass).toHaveBeenCalledOnce();
  });

  it('counts the sky and three’s background as reading no light', () => {
    const list = listOf(new THREE.ShaderMaterial(), new THREE.ShaderMaterial());
    list.opaque[0]!.object.userData = { [ENGINE_DRAW_FLAG]: true };
    list.opaque[1]!.object.removeFromParent();
    expect(runListedPass([new THREE.DirectionalLight()], list).threePass).not.toHaveBeenCalled();
  });

  it('decides on the scene’s override material, which three draws every surface with (edge case)', () => {
    const scene = new THREE.Scene();
    scene.overrideMaterial = new THREE.MeshStandardMaterial();
    const list = listOf(new THREE.MeshBasicMaterial());
    expect(runListedPass([new THREE.DirectionalLight()], list, scene).threePass).toHaveBeenCalledOnce();
  });

  it('draws the maps for a scene a reader reads, such as the fog volumes (edge case)', () => {
    const fogged = new THREE.Scene();
    const { renderer, threePass } = fakeRenderer();
    (renderer as { renderLists: unknown }).renderLists = { get: () => listOf() };
    readShadowMaps(renderer, fogged, () => {});
    renderer.renderLists.get(fogged, 0);
    runPass(renderer, [new THREE.DirectionalLight()], fogged);
    expect(threePass).toHaveBeenCalledOnce();
  });

  it('draws no map and calls no reader for an unlit override material, as a height field draws with', () => {
    const fogged = new THREE.Scene();
    fogged.overrideMaterial = new THREE.MeshBasicMaterial();
    const { renderer, threePass } = fakeRenderer();
    (renderer as { renderLists: unknown }).renderLists = {
      get: () => listOf(new THREE.MeshStandardMaterial()),
    };
    const read = vi.fn();
    readShadowMaps(renderer, fogged, read);
    renderer.renderLists.get(fogged, 0);
    runPass(renderer, [new THREE.DirectionalLight()], fogged);
    expect([threePass, read].map((call) => call.mock.calls.length)).toEqual([0, 0]);
  });

  it('draws the maps of a pass whose render list it never saw taken (edge case)', () => {
    const { renderer, threePass } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    runPass(renderer, [new THREE.DirectionalLight()], new THREE.Scene());
    expect(threePass).toHaveBeenCalledOnce();
  });
});

describe('readShadowMaps', () => {
  it('reads the maps after three’s pass and the omni copies, for the scene and camera rendered', () => {
    const order: string[] = [];
    const copy = vi.spyOn(OmniShadowCopy.prototype, 'copy').mockImplementation(() => order.push('copy'));
    const { renderer, threePass } = fakeRenderer();
    threePass.mockImplementation(() => order.push('three'));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const reader = vi.fn(() => order.push('read'));
    readShadowMaps(renderer, scene, reader);

    renderer.shadowMap.render([omniLight()], scene, camera);

    expect(order).toEqual(['three', 'copy', 'read']);
    expect(reader).toHaveBeenCalledWith(camera);
    copy.mockRestore();
  });

  it('calls a reader that a module evaluated again adds to a pass already wrapped (edge case)', async () => {
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);
    vi.resetModules();
    const reloaded = await import('./shadowPass');
    const reader = vi.fn();
    reloaded.readShadowMaps(renderer, SCENE, reader);

    runPass(renderer, []);

    expect(reader).toHaveBeenCalledOnce();
  });

  it('stops calling a reader once its disposer runs (error case)', () => {
    const { renderer } = fakeRenderer();
    const reader = vi.fn();
    const stop = readShadowMaps(renderer, SCENE, reader);
    stop();

    runPass(renderer, []);

    expect(reader).not.toHaveBeenCalled();
  });

  it('keeps a later reader of the scene when an earlier disposer runs again (edge case)', () => {
    const { renderer } = fakeRenderer();
    const stopEarlier = readShadowMaps(renderer, SCENE, vi.fn());
    stopEarlier();
    const later = vi.fn();
    readShadowMaps(renderer, SCENE, later);
    stopEarlier();

    runPass(renderer, []);

    expect(later).toHaveBeenCalledOnce();
  });

  it('calls no reader for a render of another scene, such as the tone pass quad', () => {
    const { renderer } = fakeRenderer();
    const reader = vi.fn();
    readShadowMaps(renderer, SCENE, reader);

    runPass(renderer, [], new THREE.Scene());

    expect(reader).not.toHaveBeenCalled();
  });
});

/** three's own module source. Its exports map exposes `"./src/*"`. */
function threeSource(path: string): string {
  return readFileSync(createRequire(import.meta.url).resolve(`three/src/${path}`), 'utf8');
}

describe('the shadow pass under a frame profile', () => {
  it('times three’s pass as the Shadows step and the readers as the Fog step', () => {
    let time = 0;
    const { renderer, threePass } = fakeRenderer();
    threePass.mockImplementation(() => (time += 3));
    readShadowMaps(renderer, SCENE, () => (time += 2));

    const stats = profiledWindow(
      renderer,
      () => time,
      () => runPass(renderer, [new THREE.DirectionalLight()])
    );

    expect(stepCpuMs(stats)).toEqual([
      ['Shadows', 3],
      ['Fog', 2],
      ['Other', 0],
    ]);
  });

  it('times every reader together as the one Fog step', () => {
    let time = 0;
    const { renderer } = fakeRenderer();
    readShadowMaps(renderer, SCENE, () => (time += 2));
    readShadowMaps(renderer, SCENE, () => (time += 5));

    const stats = profiledWindow(
      renderer,
      () => time,
      () => runPass(renderer, [new THREE.DirectionalLight()])
    );

    expect(stepCpuMs(stats)).toEqual([
      ['Shadows', 0],
      ['Fog', 7],
      ['Other', 0],
    ]);
  });

  it('times a render a reader makes as part of the Fog step, not as another run', () => {
    let time = 0;
    const { renderer, threePass } = fakeRenderer();
    threePass.mockImplementation(() => (time += 3));
    const fogged = new THREE.Scene();
    readShadowMaps(renderer, fogged, () => {
      time += 2;
      runPass(renderer, [new THREE.DirectionalLight()]);
    });
    const camera = new THREE.PerspectiveCamera();

    const stats = profiledWindow(
      renderer,
      () => time,
      () => renderer.shadowMap.render([new THREE.DirectionalLight()], fogged, camera)
    );

    expect(timingsOf(stats).steps.map((s) => [s.step, s.cpuMs, s.runsPerFrame])).toEqual([
      ['Shadows', 3, 1],
      ['Fog', 5, 1],
      ['Other', 0, 1],
    ]);
  });

  it('times no Shadows step for a render with no light, such as a fog pass (edge case)', () => {
    const { renderer } = fakeRenderer();
    installPreviewerShadowPass(renderer);

    const stats = profiledWindow(
      renderer,
      () => 0,
      () => runPass(renderer, [])
    );

    expect(stepCpuMs(stats)).toEqual([['Other', 0]]);
  });

  it('times no Fog step for a render of a scene no reader reads, such as the tone pass quad', () => {
    const { renderer } = fakeRenderer();
    readShadowMaps(renderer, SCENE, () => {});

    const stats = profiledWindow(
      renderer,
      () => 0,
      () => runPass(renderer, [], new THREE.Scene())
    );

    expect(stepCpuMs(stats)).toEqual([['Other', 0]]);
  });
});

describe('three’s renderer, as the pass relies on it', () => {
  it('uploads the lights after the shadow pass, so the copy and the lookup matrices land first', () => {
    const renderer = threeSource('renderers/WebGLRenderer.js');
    const pass = renderer.indexOf('shadowMap.render( shadowsArray, scene, camera );');
    expect(pass).toBeGreaterThan(0);
    expect(renderer.indexOf('currentRenderState.setupLights();', pass)).toBeGreaterThan(pass);
  });

  it('builds a map only for a shadow that has none, and renders an omni light into a cube', () => {
    const shadowPass = threeSource('renderers/webgl/WebGLShadowMap.js');
    expect(shadowPass).toContain('if ( shadow.map === null || typeChanged === true ) {');
    expect(shadowPass).toContain(
      'const faceCount = shadow.map.isWebGLCubeRenderTarget ? 6 : shadow.getViewportCount();'
    );
    expect(shadowPass).toContain('renderer.setRenderTarget( shadow.map, face );');
  });

  it('overwrites an omni light’s matrix in its pass, which the copy writes after (edge case)', () => {
    const shadowPass = threeSource('renderers/webgl/WebGLShadowMap.js');
    expect(shadowPass).toContain('shadowMatrix.makeTranslation( - _lightPositionWorld.x');
    expect(shadowPass).toContain('const far = light.distance || camera.far;');
  });

  it('hands each light’s own matrix to the lit programs by reference', () => {
    const lights = threeSource('renderers/webgl/WebGLLights.js');
    expect(lights).toContain('state.pointShadowMatrix[ pointLength ] = light.shadow.matrix;');
    expect(lights).toContain('state.spotLightMatrix[ spotLength ] = shadow.matrix;');
  });
});
