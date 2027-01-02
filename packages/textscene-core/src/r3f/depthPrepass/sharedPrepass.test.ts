import * as THREE from 'three';
import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { describe, expect, it, onTestFinished } from 'vitest';
import { buildFogOnlySky } from '../../resources/sky/shaderSky.js';
import { drawWith, registerEnvironmentPart } from '../environment/sceneEnvironment.js';
import { showSkyBackground } from '../sky/skyBackground.js';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { takeFramesToConverge } from '../viewStatus/awaitedWork.js';
import {
  SSAO_ENVIRONMENT_DEFAULTS,
  SSAO_PROJECT_DEFAULTS,
} from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import {
  SSIL_ENVIRONMENT_DEFAULTS,
  SSIL_PROJECT_DEFAULTS,
} from '../../godot/rendering/environment/screenSpaceIndirectLighting.js';
import { createBackBuffers, type BackBufferOptions } from '../../shaders/spatial/backBuffers.js';
import { generatedMaterial } from '../../shaders/material/baseMaterialShader.js';
import { disposeSpatial, transpileSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';
import { setBuffersRead } from '../../shaders/spatial/buffersRead.js';
import { PLAIN_SAMPLERS } from '../../shaders/spatial/storedSampler.js';
import {
  createDepthPrepass,
  setPrepassDraw,
  type DepthPrepassOptions,
} from '../../shaders/pipeline/depthPrepass.js';
import { createSceneDepthPrepass } from './depthPrepass.js';
import { drawWithDebugSurfaces, setDebugReplacements } from '../../shaders/pipeline/debugSurfaces.js';
import { renderScene3D, sceneTransformRevision } from '../sceneCull/renderScene3D.js';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime.js';
import { timeEachDraw } from '../frameProfile/frameRecording.js';
import { setNormalRoughnessDraw } from '../../shaders/pipeline/normalRoughnessDraws.js';
import { installEffectStageReader } from '../../shaders/effects/effectStageReader.js';
import { installGodotShading } from '../../shaders/godotShading.js';
import { loadOcclusionDraw } from '../screenSpaceAmbientOcclusion/occlusionDraw.js';
import { loadIndirectLightDraw } from '../screenSpaceIndirectLighting/indirectLightDraw.js';
import { loadReflectionDraw } from '../screenSpaceReflection/reflectionDraw.js';
import { loadDepthDraw } from '../screenSpaceEffects/depthDraw.js';
import { loadLastFrameDraw } from '../screenSpaceEffects/lastFrameDraw.js';
import {
  SceneScreenSpaceEffects,
  type ScreenSpaceSettings,
} from '../screenSpaceEffects/sceneScreenSpaceEffects.js';

type Effect = 'ssao' | 'ssil' | 'ssr';

async function settingsFor(
  effect: Effect,
  drawsDepthPrepass: boolean,
  scene?: THREE.Scene
): Promise<ScreenSpaceSettings> {
  return {
    reflection:
      effect === 'ssr'
        ? {
            ssr: { maxSteps: 64, fadeIn: 0.15, fadeOut: 2, depthTolerance: 0.2 },
            isHalfSize: true,
            draw: await loadReflectionDraw(),
          }
        : null,
    occlusion:
      effect === 'ssao'
        ? {
            ssao: SSAO_ENVIRONMENT_DEFAULTS,
            project: SSAO_PROJECT_DEFAULTS,
            draw: await loadOcclusionDraw(),
          }
        : null,
    indirectLight:
      effect === 'ssil'
        ? {
            ssil: SSIL_ENVIRONMENT_DEFAULTS,
            project: SSIL_PROJECT_DEFAULTS,
            draw: await loadIndirectLightDraw(),
          }
        : null,
    depth: { project: SSAO_PROJECT_DEFAULTS, draw: await loadDepthDraw() },
    lastFrame: {
      drawsContinuously: false,
      source: null,
      draw: await loadLastFrameDraw(),
      revision: 0,
      get transforms() {
        return scene ? sceneTransformRevision(scene) : 0;
      },
      work: null,
      quality: DEFAULT_QUALITY,
    },
    drawsDepthPrepass,
    scattering: null,
  };
}

function worldBuffer(samples = 0) {
  const target = new THREE.WebGLRenderTarget(32, 32, { samples });
  if (!samples) target.depthTexture = new THREE.DepthTexture(32, 32, THREE.FloatType);
  onTestFinished(() => target.dispose());
  return target;
}

interface View {
  options?: DepthPrepassOptions;
  backOptions?: BackBufferOptions;
  effect?: Effect;
  shader?: boolean;
  hint?: 'hint_screen_texture' | 'hint_normal_roughness_texture';
  stencil?: boolean;
  requestFrame?: () => void;
}

async function view(
  {
    options = {},
    backOptions,
    effect,
    shader = true,
    hint = 'hint_normal_roughness_texture',
    stencil = false,
    requestFrame = () => {},
  }: View = {},
  makeDepth = createDepthPrepass
) {
  const { renderer } = await testRenderer();
  installGodotShading(renderer, { renderingMethod: options.renderingMethod });
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 4;
  const scene = new THREE.Scene();
  const settings = effect ? await settingsFor(effect, options.isEnabled ?? true, scene) : null;
  if (settings) {
    const effects = new SceneScreenSpaceEffects(renderer, () => settings, requestFrame);
    scene.add(effects.lastSentinel, effects.firstSentinel);
    scene.onBeforeRender = (gl) => effects.begin(gl.getRenderTarget());
    scene.onAfterRender = effects.end;
    onTestFinished(() => effects.dispose());
  }
  const depth = makeDepth(options);
  const back = createBackBuffers(backOptions);
  const surface = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ stencilWrite: stencil })
  );
  const reader = new THREE.Mesh(surface.geometry, new THREE.MeshBasicMaterial({ transparent: true }));
  reader.visible = shader;
  setBuffersRead(reader.material, {
    hints: new Set([hint]),
    samplers: PLAIN_SAMPLERS,
  });
  const plain = new THREE.MeshDepthMaterial({ colorWrite: false });
  const normals = new THREE.MeshNormalMaterial();
  setPrepassDraw(surface.material, { material: plain });
  setNormalRoughnessDraw(surface.material, { material: normals });
  const draws: string[] = [];
  const normalTargets: THREE.WebGLRenderTarget[] = [];
  plain.onBeforeRender = () => {
    draws.push('depth');
  };
  normals.onBeforeRender = (gl) => {
    normalTargets.push(gl.getRenderTarget()!);
    draws.push('normal');
  };
  surface.material.onBeforeRender = () => {
    draws.push('colour');
  };
  scene.add(depth.first, depth.last, back.first, back.last, surface, reader);
  onTestFinished(() => {
    depth.dispose();
    back.dispose();
    surface.geometry.dispose();
    for (const material of [surface.material, reader.material, plain, normals]) material.dispose();
  });
  function draw(target: THREE.WebGLRenderTarget, root: THREE.Object3D = scene) {
    draws.length = 0;
    normalTargets.length = 0;
    renderer.setRenderTarget(target);
    renderer.render(root, camera);
    return draws;
  }
  return { surface, reader, draw, normalTargets, back, scene, depth, renderer, camera, settings };
}

const CASES: (View & { name: string; pass: 'depth' | 'normal' | 'none' })[] = [
  { name: 'SSAO', effect: 'ssao', shader: false, pass: 'normal' },
  { name: 'SSIL', effect: 'ssil', shader: false, pass: 'normal' },
  { name: 'SSR', effect: 'ssr', shader: false, pass: 'normal' },
  { name: 'shader', pass: 'normal' },
  { name: 'shader with SSAO', effect: 'ssao', pass: 'normal' },
  { name: 'no reader', shader: false, pass: 'depth' },
  { name: 'probe capture', effect: 'ssao', options: { isProbeCapture: () => true }, pass: 'depth' },
  { name: 'prepass disabled', effect: 'ssao', options: { isEnabled: false }, pass: 'none' },
  { name: 'forced by stencil', effect: 'ssao', options: { isEnabled: false }, stencil: true, pass: 'normal' },
  { name: 'Mobile', options: { renderingMethod: 'mobile' }, pass: 'none' },
  { name: 'Compatibility', options: { renderingMethod: 'gl_compatibility' }, pass: 'depth' },
];

describe.each([0, 4])('opaque surface at WebGL samples=%i', (samples) => {
  it.each(CASES)('$name', async ({ pass, ...inputs }) => {
    const { draw, normalTargets, back } = await view(inputs);
    const stages: THREE.Texture[] = [];
    const readbacks: string[] = [];
    onTestFinished(
      installEffectStageReader((_gl, name, target) => {
        readbacks.push(name);
        if (name === 'normal-roughness' && 'texture' in target) stages.push(target.texture);
      })
    );
    const target = worldBuffer(samples);
    const normalDraws = pass === 'normal' ? Array<string>(samples || 1).fill('normal') : [];
    const depthDraws = pass === 'depth' || (pass === 'normal' && samples) ? ['depth'] : [];
    expect(draw(target)).toEqual([...normalDraws, ...depthDraws, 'colour']);
    expect(stages).toHaveLength(pass === 'normal' ? 1 : 0);
    if (inputs.effect === 'ssao') {
      expect(readbacks).toEqual(pass === 'normal' ? ['normal-roughness', 'screen-space depth', 'ssao'] : []);
    }
    if (inputs.effect === 'ssil') {
      expect(readbacks).toEqual(['normal-roughness', 'screen-space depth', 'ssil', 'last frame']);
    }
    if (inputs.options?.isEnabled === false && pass === 'none' && inputs.shader !== false) {
      expect(back.textures.normalRoughness?.image).toMatchObject({
        width: target.width,
        height: target.height,
      });
      return;
    }
    if (inputs.shader !== false) expect(back.textures.normalRoughness).toBe(stages[0] ?? null);
    if (pass !== 'normal' || inputs.shader === false) {
      expect(back.textures.normalRoughness).toBeNull();
    } else if (samples) {
      expect(back.textures.normalRoughness).toBeInstanceOf(THREE.Texture);
      expect(normalTargets.map((t) => t.texture)).not.toContain(back.textures.normalRoughness);
    } else {
      expect(back.textures.normalRoughness).toBe(normalTargets[0]!.texture);
    }
  });

  it('resizes unwritten normals and drops their storage when the last reader disappears', async () => {
    const { draw, back, reader, surface, normalTargets } = await view({ options: { isEnabled: false } });
    const target = worldBuffer(samples);
    expect(draw(target)).toEqual(['colour']);
    const reserved = back.textures.normalRoughness!;
    target.setSize(29, 19);
    expect(draw(target)).toEqual(['colour']);
    expect(back.textures.normalRoughness?.image).toMatchObject({ width: 29, height: 19 });
    let releases = 0;
    reserved.renderTarget!.addEventListener('dispose', () => releases++);
    reader.visible = false;
    expect(draw(target)).toEqual(['colour']);
    expect(back.textures.normalRoughness).toBeNull();
    expect(releases).toBe(1);
    reader.visible = true;
    surface.material.stencilWrite = true;
    draw(target);
    expect(normalTargets).toHaveLength(samples || 1);
    expect(back.textures.normalRoughness).not.toBe(reserved);
    surface.material.stencilWrite = false;
    expect(draw(target)).toEqual(['colour']);
    expect(back.textures.normalRoughness?.image).toMatchObject({ width: 29, height: 19 });
  });
});

describe.each([0, 4])('debug material at WebGL samples=%i', (samples) => {
  const cases: (View & { name: string; replaced: boolean })[] = [
    { name: 'a shader reads normals', replaced: true },
    { name: 'only SSAO reads normals', effect: 'ssao', shader: false, replaced: true },
    { name: 'only a screen read', hint: 'hint_screen_texture', replaced: false },
  ];

  const modes = ['lighting', 'shadow-splits'] as const;
  it.each(modes.flatMap((mode) => cases.map((row) => ({ ...row, mode }))))(
    'uses the depth and normals of the right material in $mode with $name',
    async ({ mode, replaced, ...inputs }) => {
      const { draw, surface } = await view(inputs, createSceneDepthPrepass);
      const replacement = new THREE.MeshBasicMaterial();
      const depth = new THREE.MeshDepthMaterial({ colorWrite: false });
      const normal = new THREE.MeshNormalMaterial();
      const variants: string[] = [];
      depth.onBeforeRender = () => {
        variants.push('depth');
      };
      normal.onBeforeRender = () => {
        variants.push('normal');
      };
      setPrepassDraw(replacement, { material: depth });
      setNormalRoughnessDraw(replacement, { material: normal });
      setDebugReplacements(surface.material, () => ({
        material: replacement,
        dispose: () => {
          replacement.dispose();
          depth.dispose();
          normal.dispose();
        },
      }));
      const target = worldBuffer(samples);
      const original = drawWithDebugSurfaces(mode, draw, target);
      expect(original).toEqual(replaced ? ['colour'] : ['depth', 'colour']);
      const expected = replaced ? Array<string>(samples || 1).fill('normal') : [];
      if (samples && replaced) expected.push('depth');
      expect(variants).toEqual(expected);
      const count = variants.length;
      expect(draw(target)).toContain(replaced ? 'normal' : 'depth');
      expect(variants).toHaveLength(count);
    }
  );

  it('leaves both kinds of reader without a prepass in Overdraw', async () => {
    const { draw, back } = await view({ effect: 'ssao' }, createSceneDepthPrepass);
    const target = worldBuffer(samples);
    expect(drawWithDebugSurfaces('overdraw', draw, target)).toEqual(['colour']);
    expect(back.textures.normalRoughness).toBeNull();
    expect(draw(target)).toContain('normal');
    expect(back.textures.normalRoughness).not.toBeNull();
  });
});

// A stage can still point at its old texture. Observe both ordinary draws and replayed programs.
function watchHistory(renderer: THREE.WebGLRenderer) {
  const clearedLevels: number[] = [];
  const drawn = new Set<THREE.WebGLRenderTarget>();
  let history: readonly THREE.WebGLRenderTarget[] = [];
  const stages: string[] = [];
  onTestFinished(
    timeEachDraw(renderer, {
      beginDraw() {
        const target = renderer.getRenderTarget();
        if (target) drawn.add(target);
      },
      beginClear(colour) {
        const target = renderer.getRenderTarget();
        const level = target && history.indexOf(target);
        if (!colour || level === null || level < 0) return;
        clearedLevels.push(level);
        expect(renderer.getClearColor(new THREE.Color()).getHex()).toBe(0);
        expect(renderer.getClearAlpha()).toBe(0);
        stages.push('clear history');
      },
      end() {},
    })
  );
  onTestFinished(
    installEffectStageReader((_gl, name, target) => {
      stages.push(name);
      if (name !== 'trace' && name !== 'ssil' && name !== 'last frame') return;
      const levels = target instanceof THREE.WebGLRenderTarget ? [target] : target;
      expect(levels.length).toBeGreaterThan(0);
      for (const level of levels) expect(drawn.has(level)).toBe(true);
      if (name === 'last frame') history = levels;
    })
  );
  return {
    get levels() {
      return history;
    },
    clearedLevels,
    start() {
      stages.length = 0;
      drawn.clear();
      clearedLevels.length = 0;
      return stages;
    },
  };
}

describe('prepass targets', () => {
  it.each(['shared', 'standalone'])(
    'chooses the host normal material once per %s prepass across surfaces and samples',
    async (path) => {
      const first = new THREE.MeshNormalMaterial();
      const next = new THREE.MeshNormalMaterial();
      onTestFinished(() => {
        first.dispose();
        next.dispose();
      });
      let chosen = first;
      let requests = 0;
      const { surface, scene, draw, depth } = await view({
        backOptions: {
          unsetNormalRoughness: (material) => {
            if (material.transparent) return null;
            requests++;
            return { material: chosen };
          },
        },
      });
      if (path === 'standalone') scene.remove(depth.first, depth.last);
      setNormalRoughnessDraw(surface.material, null);
      scene.add(new THREE.Mesh(surface.geometry, surface.material));
      const painted: string[] = [];
      first.onBeforeRender = () => {
        painted.push('first');
        chosen = next;
      };
      next.onBeforeRender = () => {
        painted.push('next');
      };
      const world = worldBuffer(4);
      draw(world);
      expect(painted).toEqual(Array(8).fill('first'));
      expect(requests).toBe(1);
      painted.length = 0;
      draw(world);
      expect(painted).toEqual(Array(8).fill('next'));
      expect(requests).toBe(2);
    }
  );

  it('fits reserved normals to the canvas drawing buffer after resize and pixel ratio changes', async () => {
    const { renderer, scene, camera, back } = await view({ options: { isEnabled: false } });
    renderer.setRenderTarget(null);
    renderer.setPixelRatio(2);
    renderer.setSize(32, 24, false);
    renderer.render(scene, camera);
    expect(back.textures.normalRoughness?.image).toMatchObject({ width: 64, height: 48 });
    renderer.setSize(28, 15, false);
    renderer.setPixelRatio(1);
    renderer.render(scene, camera);
    expect(back.textures.normalRoughness?.image).toMatchObject({ width: 28, height: 15 });
  });

  // SSIL samples the last level. A half-size reflection reads level one when both share a full frame.
  it.each([
    { effect: 'ssr', light: false, half: true, levels: [0] },
    { effect: 'ssil', light: true, half: false, levels: [5] },
    { effect: 'ssr', light: true, half: true, levels: [1, 5] },
    { effect: 'ssr', light: true, half: false, levels: [0, 5] },
  ] as const)(
    'clears the active history levels $levels on a new scene and preserves them across live writes',
    async ({ effect, light, half, levels }) => {
      const { draw, renderer, settings, camera } = await view({ effect });
      if (settings!.reflection) settings!.reflection.isHalfSize = half;
      if (light && effect === 'ssr')
        settings!.indirectLight = (await settingsFor('ssil', true)).indirectLight;
      const world = worldBuffer();
      const history = watchHistory(renderer);
      const original = {};
      settings!.lastFrame = { ...settings!.lastFrame!, source: original, revision: 0 };
      draw(world);
      let releases = 0;
      const first = history.levels.map((target) => {
        target.addEventListener('dispose', () => releases++);
        target.texture.addEventListener('dispose', () => releases++);
        return { target, texture: target.texture };
      });
      expect(first.length).toBeGreaterThan(0);

      function frame(source: object, revision: number) {
        settings!.lastFrame = { ...settings!.lastFrame!, source, revision };
        const stages = history.start();
        draw(world);
        expect(stages.at(-1)).toBe('last frame');
        if (light) expect(stages).toContain('ssil');
        if (effect === 'ssr') expect(stages).toContain('trace');
        expect(releases).toBe(0);
        expect(history.levels).toHaveLength(first.length);
        for (const [index, { target, texture }] of first.entries()) {
          expect(history.levels[index]).toBe(target);
          expect(target.texture).toBe(texture);
        }
        return stages;
      }

      camera.position.x += 0.2;
      expect(frame(original, 1)).not.toContain('clear history');
      const edited = {};
      const stages = frame(edited, 2);
      expect(history.clearedLevels.sort()).toEqual(levels);
      expect(stages.lastIndexOf('clear history')).toBeLessThan(stages.indexOf(light ? 'ssil' : 'trace'));
      expect(frame(edited, 2)).not.toContain('clear history');
      expect(frame(edited, 3)).not.toContain('clear history');
      // A new host scene can start at the revision number of its predecessor.
      expect(frame({}, 3)).toContain('clear history');
    }
  );

  it('reports and draws the remaining indirect light bounces after a change and stops at rest', async () => {
    let requests = 0;
    const { draw, renderer, camera, settings } = await view({
      effect: 'ssil',
      requestFrame: () => requests++,
    });
    const world = worldBuffer();
    const { start } = watchHistory(renderer);
    function frame() {
      requests = 0;
      const stages = start();
      draw(world);
      expect(stages).toEqual(['normal-roughness', 'screen-space depth', 'ssil', 'last frame']);
      const left = takeFramesToConverge(renderer);
      expect(requests).toBe(left > 0 ? 1 : 0);
      return left;
    }
    const initial = frame();
    expect(initial).toBeGreaterThan(1);
    expect(frame()).toBe(initial - 1);
    camera.position.x += 0.5;
    expect(frame()).toBe(initial);
    for (let left = initial - 1; left >= 0; left--) expect(frame()).toBe(left);
    expect(frame()).toBe(0);
    settings!.lastFrame = { ...settings!.lastFrame!, quality: { ...DEFAULT_QUALITY, shadows: false } };
    expect(frame()).toBe(initial);
    expect(frame()).toBe(initial - 1);
    world.setSize(48, 48);
    expect(frame()).toBe(initial);
  });

  it.each(['ssr', 'ssil'] as const)(
    'keeps a still %s view settled across continuous preview frames and follows the next edit',
    async (effect) => {
      let requests = 0;
      const { renderer, scene, camera, settings, surface } = await view({
        effect,
        requestFrame: () => requests++,
      });
      settings!.lastFrame!.drawsContinuously = true;
      const world = worldBuffer();
      let tick = 0;
      function frame() {
        requests = 0;
        canvasShaderTime(renderer).advance(++tick, 0, 3600);
        renderer.setRenderTarget(world);
        renderScene3D(renderer, scene, camera);
        const left = takeFramesToConverge(renderer);
        expect(requests).toBe(left > 0 ? 1 : 0);
        return left;
      }
      const initial = frame();
      expect(initial).toBeGreaterThan(0);
      for (let left = initial - 1; left >= 0; left--) expect(frame()).toBe(left);
      for (let idle = 0; idle <= initial; idle++) expect(frame()).toBe(0);
      surface.position.x += 0.25;
      expect(frame()).toBe(initial);
      for (let left = initial - 1; left >= 0; left--) expect(frame()).toBe(left);
      expect(frame()).toBe(0);
      settings!.lastFrame!.drawsContinuously = false;
      expect(frame()).toBe(initial);
    }
  );

  it.each(['ssr', 'ssil'] as const)(
    'settles %s after a host moves a surface without a scene edit',
    async (effect) => {
      let requests = 0;
      const { draw, renderer, surface } = await view({ effect, requestFrame: () => requests++ });
      const world = worldBuffer();
      let tick = 0;
      function frame() {
        canvasShaderTime(renderer).advance(++tick, 0, 3600);
        requests = 0;
        draw(world);
        const left = takeFramesToConverge(renderer);
        expect(requests).toBe(left > 0 ? 1 : 0);
        return left;
      }
      const first = frame();
      expect(first).toBeGreaterThan(0);
      for (let left = first - 1; left >= 0; left--) expect(frame()).toBe(left);
      surface.position.x += 0.25;
      expect(frame()).toBe(first);
      for (let left = first - 1; left >= 0; left--) expect(frame()).toBe(left);
    }
  );

  it('restarts an indirect light gather when shader time jumps or stops during a redraw', async () => {
    const { renderer, draw } = await view({ effect: 'ssil' });
    const clock = canvasShaderTime(renderer);
    const world = worldBuffer();
    function frame() {
      draw(world);
      return takeFramesToConverge(renderer);
    }
    clock.set(1, 0, 3600);
    const gathers = frame();
    expect(gathers).toBeGreaterThan(1);
    clock.set(2, 1, 3600);
    expect(frame()).toBe(gathers);
    clock.set(3, 1, 3600);
    expect(frame()).toBe(gathers - 1);
    clock.advance(4, 0.1, 3600);
    expect(frame()).toBe(gathers);
    clock.advance(5, 0, 3600);
    expect(frame()).toBe(gathers);
    for (let left = gathers - 1; left >= 0; left--) {
      clock.advance(5 + gathers - left, 0, 3600);
      expect(frame()).toBe(left);
    }
  });

  it('finishes indirect lighting while a second viewport draws a temporary fog sky', async () => {
    const { renderer, scene, camera, settings } = await view({ effect: 'ssil' });
    const root = worldBuffer();
    const child = worldBuffer();
    const light = settings!.indirectLight;
    const fog = {};
    const { background } = buildFogOnlySky();
    onTestFinished(() => background.dispose());
    onTestFinished(
      registerEnvironmentPart(scene, fog, () => {
        const hide = showSkyBackground(scene);
        background.drawIn(scene, 1, new THREE.Euler());
        return hide;
      })
    );
    let tick = 0;
    function frame() {
      canvasShaderTime(renderer).advance(++tick, 0, 3600);
      settings!.indirectLight = null;
      drawWith(scene, fog, null, () => {
        expect(background.parent).toBe(scene);
        renderer.setRenderTarget(child);
        renderScene3D(renderer, scene, camera);
      });
      expect(background.parent).toBeNull();
      settings!.indirectLight = light;
      renderer.setRenderTarget(root);
      renderScene3D(renderer, scene, camera);
      return takeFramesToConverge(renderer);
    }
    const gathers = frame();
    expect(gathers).toBeGreaterThan(1);
    for (let left = gathers - 1; left >= 0; left--) expect(frame()).toBe(left);
  });

  it('restarts both histories when a mesh moves on the last gather of a second viewport', async () => {
    const { renderer, scene, camera, surface, settings } = await view({ effect: 'ssr' });
    const reflection = worldBuffer();
    const bounce = worldBuffer();
    const light = (await settingsFor('ssil', true)).indirectLight;
    let tick = 0;
    function frame() {
      canvasShaderTime(renderer).advance(++tick, 0, 3600);
      settings!.indirectLight = null;
      renderer.setRenderTarget(reflection);
      renderScene3D(renderer, scene, camera);
      const trace = takeFramesToConverge(renderer);
      settings!.indirectLight = light;
      renderer.setRenderTarget(bounce);
      renderScene3D(renderer, scene, camera);
      return [trace, takeFramesToConverge(renderer)] as const;
    }
    const [trace, gathers] = frame();
    expect(trace).toBe(1);
    expect(gathers).toBeGreaterThan(1);
    for (let left = gathers - 1; left > 0; left--) expect(frame()).toEqual([0, left]);
    surface.position.x += 0.25;
    expect(frame()).toEqual([trace, gathers]);
    for (let left = gathers - 1; left >= 0; left--) expect(frame()).toEqual([0, left]);
    expect(frame()).toEqual([trace, gathers]);
  });

  it('draws the first reflection again after switching out of indirect lighting', async () => {
    let requests = 0;
    const { draw, renderer, settings } = await view({ effect: 'ssr', requestFrame: () => requests++ });
    const world = worldBuffer();
    const { start } = watchHistory(renderer);
    function frame() {
      requests = 0;
      const stages = start();
      draw(world);
      expect(stages).toContain('trace');
      expect(stages.at(-1)).toBe('last frame');
      const left = takeFramesToConverge(renderer);
      expect(requests).toBe(left > 0 ? 1 : 0);
      return left;
    }
    expect(frame()).toBe(1);
    settings!.indirectLight = (await settingsFor('ssil', true)).indirectLight;
    const bounces = frame();
    expect(bounces).toBeGreaterThan(1);
    for (let left = bounces - 1; left >= 0; left--) expect(frame()).toBe(left);
    settings!.indirectLight = null;
    expect(frame()).toBe(1);
    expect(frame()).toBe(0);
  });

  it('brings back the clamped screen sampler when a shader returns after a frame without reads', async () => {
    const { reader, draw, back } = await view();
    const world = worldBuffer();
    reader.material.dispose();
    reader.material = new THREE.MeshBasicMaterial({ transparent: true });
    setBuffersRead(reader.material, {
      hints: new Set(['hint_screen_texture']),
      samplers: {
        ...PLAIN_SAMPLERS,
        hint_screen_texture: { anisotropy: 4, repeats: true, clamps: true },
      },
    });
    const check = () => {
      draw(world);
      expect(back.textures.color?.wrapS).toBe(THREE.RepeatWrapping);
      expect(back.textures.clamped!.color.texture?.wrapS).toBe(THREE.ClampToEdgeWrapping);
    };
    check();
    reader.visible = false;
    draw(world);
    reader.visible = true;
    check();
  });

  it('shares a depth attachment only within one view, even for cameras on one scene', async () => {
    const { draw, normalTargets } = await view();
    const root = worldBuffer();
    const sub = worldBuffer();
    draw(root);
    const before = normalTargets[0]!;
    expect(before.depthTexture).toBe(root.depthTexture);
    draw(sub);
    expect(normalTargets[0]!.texture).not.toBe(before.texture);
    expect(normalTargets[0]!.depthTexture).toBe(sub.depthTexture);
    draw(root);
    expect(normalTargets[0]).toBe(before);
  });

  it('releases both successive attachments on resize and a stencil edit without owning the world depth', async () => {
    const { draw, normalTargets, depth } = await view();
    const world = worldBuffer();
    const freed: THREE.WebGLRenderTarget[] = [];
    const freedDepths: THREE.DepthTexture[] = [];
    function observe() {
      draw(world);
      const target = normalTargets[0]!;
      expect(target.depthTexture).toBe(world.depthTexture);
      expect([target.width, target.height]).toEqual([world.width, world.height]);
      target.addEventListener('dispose', () => freed.push(target));
      const borrowed = target.depthTexture!;
      borrowed.addEventListener('dispose', () => freedDepths.push(borrowed));
      return target;
    }
    const original = observe();
    world.setSize(80, 64);
    expect(freed).toEqual([original]);
    const resized = observe();
    world.dispose();
    world.stencilBuffer = true;
    world.depthTexture = new THREE.DepthTexture(world.width, world.height, THREE.FloatType);
    world.depthTexture.format = THREE.DepthStencilFormat;
    const packed = observe();
    expect(packed.stencilBuffer).toBe(true);
    depth.dispose();
    expect(freed).toEqual([original, resized, packed]);
    expect(freedDepths).toHaveLength(0);
  });

  it('copies the opaque scene with SSAO before a refracting StandardMaterial3D draws', async () => {
    const { scene, surface, draw } = await view({ effect: 'ssao', shader: false });
    const glass = generatedMaterial('StandardMaterial3D', { refraction_enabled: 'true' }, {});
    const refraction = transpileSpatial(glass.surface.code);
    onTestFinished(() => disposeSpatial(refraction));
    const pane = new THREE.Mesh(surface.geometry, refraction.material);
    scene.add(pane);
    const stages: string[] = [];
    surface.material.onBeforeRender = () => {
      expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(1);
      stages.push('opaque');
    };
    onTestFinished(
      installEffectStageReader((_gl, name) => {
        if (name === 'screen copy') stages.push(name);
      })
    );
    pane.onBeforeRender = () => {
      stages.push('refraction');
    };
    draw(worldBuffer());
    expect(stages).toEqual(['opaque', 'screen copy', 'refraction']);
  });

  it('draws the shared prepass when the host renders a mesh as the root', async () => {
    const { surface, scene, draw, back, normalTargets } = await view();
    surface.removeFromParent();
    surface.add(...scene.children);
    const target = worldBuffer();
    expect(draw(target, surface)).toEqual(['normal', 'colour']);
    expect(normalTargets[0]!.depthTexture).toBe(target.depthTexture);
    expect(back.textures.normalRoughness).toBe(normalTargets[0]!.texture);
  });

  it.each([false, true])(
    'keeps the classic material depth-only under SSAO with shader read=%s',
    async (shader) => {
      const { scene, draw, normalTargets } = await view({ effect: 'ssao', shader });
      const world = worldBuffer();
      const classic = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      const writes: { colorWrite: boolean; depthWrite: boolean; depthTest: boolean }[] = [];
      classic.material.onBeforeRender = (gl) => {
        if (gl.getRenderTarget() === world) return;
        const { colorWrite, depthWrite, depthTest } = classic.material;
        writes.push({ colorWrite, depthWrite, depthTest });
      };
      scene.add(classic);
      draw(world);
      expect(normalTargets[0]!.depthTexture).toBe(world.depthTexture);
      expect(writes).toEqual([{ colorWrite: false, depthWrite: true, depthTest: true }]);
      expect(classic.material.colorWrite).toBe(true);
      classic.geometry.dispose();
      classic.material.dispose();
    }
  );

  it('never attaches an external renderbuffer as a texture', async () => {
    const { draw, normalTargets } = await view();
    const external = new THREE.WebGLRenderTarget(32, 32);
    onTestFinished(() => external.dispose());
    expect(draw(external)).toEqual(['normal', 'depth', 'colour']);
    expect(normalTargets[0]!.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(external.depthTexture).toBeNull();
  });

  it('supports a shader host that installs just the back buffers', async () => {
    const { draw, back, depth, scene, normalTargets } = await view();
    scene.remove(depth.first, depth.last);
    const world = worldBuffer();
    expect(draw(world)).toEqual(['colour', 'normal']);
    expect(back.textures.normalRoughness).toBe(normalTargets[0]!.texture);
    expect(normalTargets[0]!.depthTexture).not.toBe(world.depthTexture);
  });

  it('restores the shader binding when a nested probe finishes in the alpha pass', async () => {
    let capturing = false;
    const { draw, reader, back, normalTargets, scene, camera } = await view({
      options: { isProbeCapture: () => capturing },
    });
    const world = worldBuffer();
    const probe = worldBuffer();
    const reads: (THREE.Texture | null)[] = [];
    const textures = back.textures;
    reader.material.onBeforeRender = (gl) => {
      reads.push(textures.normalRoughness);
      if (capturing) return;
      capturing = true;
      try {
        gl.setRenderTarget(probe);
        gl.render(scene, camera);
      } finally {
        gl.setRenderTarget(world);
        capturing = false;
      }
      reads.push(textures.normalRoughness);
    };
    expect(draw(world)).toEqual(['normal', 'colour', 'depth', 'colour']);
    const outer = normalTargets[0]!.texture;
    expect(reads).toEqual([outer, null, outer]);
  });

  it('retains exactly one depth image through a context restore', async () => {
    const { renderer, draw, normalTargets, depth } = await view();
    const world = worldBuffer();
    draw(world);
    const before = renderer.info.memory.textures;
    const first = normalTargets[0]!;
    const context = renderer.domElement;
    context.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    context.dispatchEvent(new Event('webglcontextrestored'));
    expect(draw(world)).toEqual(['normal', 'colour']);
    expect(normalTargets[0]).toBe(first);
    expect(first.depthTexture).toBe(world.depthTexture);
    expect(renderer.info.memory.textures).toBe(before);
    depth.dispose();
    expect(renderer.info.memory.textures).toBe(before - 1);
    world.dispose();
    expect(renderer.info.memory.textures).toBe(before - 3);
  });

  it('stops requesting normals when the reader leaves the view and resumes on return', async () => {
    const { draw, reader, back } = await view();
    const target = worldBuffer();
    expect(draw(target)).toEqual(['normal', 'colour']);
    reader.position.x = 100;
    expect(draw(target)).toEqual(['depth', 'colour']);
    expect(back.textures.normalRoughness).toBeNull();
    reader.position.x = 0;
    expect(draw(target)).toEqual(['normal', 'colour']);
    expect(back.textures.normalRoughness).toBeInstanceOf(THREE.Texture);
  });
});
