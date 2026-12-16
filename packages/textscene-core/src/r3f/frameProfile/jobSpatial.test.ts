import * as THREE from 'three';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { MAX_CLUSTERED_ELEMENTS_DEFAULT } from '../../godot/rendering/forwardLimits.js';
import { BakeMode } from '../../godot/scene/light.js';
import {
  decalAtlasRect,
  decalAtlasTexture,
  holdDecalTexture,
  releaseDecalTexture,
  updateDecalAtlas,
} from '../../nodes/3d/decal/decalAtlas.js';
import { parseDecal } from '../../nodes/3d/decal/parser.js';
import { heading } from '../../parser/testing/parserKit.js';
import { setup as animated } from '../../resources/textures/animatedtexture/animatedTexture.testkit.js';
import { FrameBindings, TextureProxyViews } from '../../resources/textures/animatedtexture/proxy.js';
import { bindAreaLightTextures } from '../../shaders/spatial/areaLights.js';
import { bindSceneElements } from '../../shaders/spatial/sceneElements.js';
import type { SpatialScene } from '../../shaders/spatial/spatialBindings.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { texturePropertiesOf } from '../../shaders/uniforms/textureProperties.js';
import { testRenderer } from '../../testing/recordingWebGL.js';
import {
  areaLightAtlasTexture,
  areaTexturePlacement,
  areaTextureUserData,
  holdAreaTexture,
  releaseAreaTexture,
  updateAreaLightAtlas,
} from '../areaLight/areaLightAtlas.js';
import { areaLightUserData } from '../areaLight/areaLightFalloff.js';
import { DecalObject } from '../decal/decalObject.js';
import { SceneDecals } from '../decal/sceneDecals.js';
import { lightBakeModeUserData } from '../lightBakeMode/lightBakeMode.js';
import { lightProjectorUserData } from '../lightProjector/lightProjector.js';
import { instanceMatrices, sharedInstances, writeInstanceMatrix } from '../meshes/sharedInstances.js';
import { surfaceAtlasInputs } from '../spatialShader/spatialSurface.js';
import {
  publishScenePositionalLights,
  scenePositionalLights,
} from '../surfaceLight/positionalSurfaceLights.js';
import { surfaceLightUserData } from '../surfaceLight/surfaceLight.js';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender.js';
import { setVisualLayers } from '../visualLayers.js';
import { startFrameCount } from './frameProfile.js';
import { JobRecorder } from './jobRecorder.js';
import { noiseSheet } from './jobRecorder.testkit.js';

afterEach(() => vi.restoreAllMocks());

async function setup(object: THREE.Object3D = new THREE.Mesh(new THREE.PlaneGeometry(1, 1))) {
  const { renderer } = await testRenderer();
  renderer.capabilities.maxTextureSize = 4096;
  const gl = renderer.getContext();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const material = new THREE.MeshStandardMaterial();
  if (object instanceof THREE.Mesh) object.material = material;
  scene.add(object);
  const decals = new SceneDecals(renderer, scene);
  const lights: THREE.Light[] = [];
  const jobs = new JobRecorder(() => 2).view();
  const spatial = {
    buffers: new Map(),
    uniforms: new Map(),
    textures: new Map(
      ['decal_atlas_srgb', 'decal_atlas', 'light_projector_atlas', 'area_light_atlas'].map((name) => [
        name,
        { value: null },
      ])
    ),
  } as unknown as TranspiledSpatial;
  const draw = { object, material, scene, camera, mainCamera: camera, renderId: 0 };
  const profile = startFrameCount(renderer, () => {}, undefined, undefined, jobs);
  onTestFinished(() => {
    profile.stop();
    decals.dispose();
  });
  function source(area = false, held = true) {
    const { sheet, drop } = noiseSheet(jobs);
    if (held) (area ? holdAreaTexture : holdDecalTexture)(sheet);
    onTestFinished(() => {
      drop();
      if (held) (area ? releaseAreaTexture : releaseDecalTexture)(sheet);
    });
    return sheet;
  }
  function decal(properties: Record<string, string> = {}, sheet: THREE.Texture = source()) {
    const placed = new DecalObject();
    placed.look = parseDecal(heading('Decal', { name: 'Decal' }), properties);
    placed.treeOrder = [scene.children.length];
    placed.textures.albedo = sheet;
    scene.add(placed);
    return placed;
  }
  function light(kind: 'area' | 'omni' | 'spot', held = true, sheet?: THREE.Texture) {
    const area = kind === 'area';
    const image = sheet ?? source(area, held);
    const node = area
      ? new THREE.RectAreaLight()
      : kind === 'omni'
        ? new THREE.PointLight(0xffffff, 1, 4)
        : new THREE.SpotLight(0xffffff, 1, 4);
    node.userData = area
      ? { ...areaLightUserData({ range: 4, attenuation: 1, specular: 0.5 }), ...areaTextureUserData(image) }
      : lightProjectorUserData(image);
    node.position.z = 1;
    scene.add(node);
    lights.push(node);
    return node;
  }
  function frame(
    names: string[],
    { submitted = true, baked = false, projects = true, compiling = false } = {}
  ) {
    profile.beginFrame(++draw.renderId);
    scene.updateMatrixWorld();
    updateDecalAtlas(4096);
    updateAreaLightAtlas(4096);
    fireSceneRender(scene, camera);
    publishScenePositionalLights(
      scene,
      lights.map((light) => ({ light, isVisible: light.visible }))
    );
    const state: SpatialScene = {
      camera,
      width: 64,
      height: 64,
      time: 0,
      hasEnvironment: false,
      emissiveExposure: 1,
      ambientLight: new THREE.Color(),
      directionalLights: [],
      positionalLights: scenePositionalLights(scene, renderer),
      decals: decals.shown,
      lightProjectorAtlas: decalAtlasTexture(),
      areaLightTextures: {
        atlas: areaLightAtlasTexture(),
        lut1: new THREE.Texture(),
        lut2: new THREE.Texture(),
      },
      ...(baked && { drawnLightmap: { lightmap: new THREE.DataArrayTexture(), shadowmask: null } }),
    };
    bindSceneElements(spatial, state);
    bindAreaLightTextures(spatial.textures, state.areaLightTextures);
    if (compiling) jobs.uploads.begin(0, object, material);
    jobs.uploads.surface(renderer, draw, state, spatial.textures, surfaceAtlasInputs, {
      hasProjector: projects,
      hasSoftShadows: false,
    });
    if (!compiling) jobs.uploads.begin(0, object, material);
    for (const [i, name] of names.entries()) {
      const atlas = spatial.textures.get(name)!.value;
      renderer.initTexture(atlas);
      const handle = texturePropertiesOf(renderer, atlas).__webglTexture!;
      renderer.state.bindTexture(gl.TEXTURE_2D, handle, gl.TEXTURE0 + i);
    }
    jobs.uploads.end(Number(submitted), false);
    fireSceneRenderEnd(scene, camera);
    profile.endFrame();
    jobs.drawn(2);
    return jobs.recorder.snapshot(true).jobs.map((job) => job.deliveries[0]!);
  }
  return { jobs, lights, frame, source, decal, light, object };
}

describe('spatial texture job frames', () => {
  it('pairs submitted instances without a known box by their visual layers', async () => {
    const geometry = sharedInstances(new THREE.BoxGeometry(), 1);
    writeInstanceMatrix(instanceMatrices(geometry), 0, new THREE.Matrix4());
    const { frame, decal, light, object } = await setup(new THREE.Mesh(geometry));
    decal({ cull_mask: '2' });
    light('spot');
    light('omni');
    light('area');
    const atlases = ['decal_atlas_srgb', 'light_projector_atlas', 'area_light_atlas'];
    const draw = (submitted = true) => frame(atlases, { submitted }).map((use) => use.firstFrame);
    expect(draw(false)).toEqual([null, null, null, null]);
    setVisualLayers(object, 0);
    expect(draw()).toEqual([null, null, null, null]);
    setVisualLayers(object, 1);
    expect(draw()).toEqual([null, 3, 3, 3]);
    setVisualLayers(object, 2);
    expect(frame(atlases).map((use) => [use.firstFrame, use.frameSource])).toEqual([
      [4, 'decal-atlas'],
      [3, 'projector-atlas'],
      [3, 'projector-atlas'],
      [3, 'area-light-atlas'],
    ]);
  });

  it('excludes atlas receivers with no geometry', async () => {
    const { frame, decal, light } = await setup(new THREE.Object3D());
    decal();
    light('spot');
    expect(frame(['decal_atlas_srgb', 'light_projector_atlas']).map((use) => use.firstFrame)).toEqual([
      null,
      null,
    ]);
  });

  it('tracks the accepted image and its sampled alias separately for each atlas and view', async () => {
    const { jobs, source } = await setup();
    const other = jobs.recorder.view();
    const stop = new JobRecorder(() => 1).view();
    const first = source(false, false);
    const next = source(false, false);
    const leave = other.hold(next)!;
    const { gl } = animated();
    const views = new TextureProxyViews(new FrameBindings());
    const { proxy } = views;
    const release = proxy.hold();
    const alias = proxy.clone();
    const light = new THREE.RectAreaLight();
    light.userData = areaTextureUserData(proxy);
    holdAreaTexture(proxy);
    holdDecalTexture(proxy);
    holdDecalTexture(alias);
    try {
      views.prepare(gl, first);
      views.publish(gl, first);
      updateAreaLightAtlas(4096);
      views.prepare(gl, next);
      expect(proxy.image).toBe(first.image);
      expect(proxy.pixelsForAtlas).toBe(next);
      updateDecalAtlas(4096);
      views.publish(gl, next);
      const area = areaTexturePlacement(light);
      const accepted = decalAtlasRect(proxy);
      const sampled = decalAtlasRect(alias);
      const firstUse = jobs.atlasSource(first.image.data!.buffer);
      const nextUse = jobs.atlasSource(next.image.data!.buffer);
      expect(firstUse).toBeDefined();
      expect(nextUse).toBeDefined();
      expect(jobs.uploads.source(area)).toBe(firstUse);
      expect(jobs.uploads.source(sampled)).toBe(firstUse);
      expect(jobs.uploads.source(accepted)).toBe(nextUse);
      expect(other.uploads.source(area)).toBeUndefined();
      expect(other.uploads.source(accepted)?.view).toBe(other.id);
      expect(stop.uploads.source(accepted)).toBeUndefined();
      leave();
      await Promise.resolve();
      expect(other.uploads.source(accepted)).toBeUndefined();
      expect(jobs.uploads.source(accepted)).toBe(nextUse);
    } finally {
      releaseDecalTexture(proxy);
      releaseDecalTexture(alias);
      releaseAreaTexture(proxy);
      alias.dispose();
      release();
      views.reset();
    }
    expect(decalAtlasRect(proxy)).toBeUndefined();
    expect(jobs.uploads.source(areaTexturePlacement(light))).toBeUndefined();
  });

  it.each(['area', 'omni', 'spot', 'decal'] as const)(
    'keeps the %s source the atlas copied until a repack',
    async (kind) => {
      const { jobs, frame, source, light, decal } = await setup();
      const { player, gl } = animated('one_shot = true');
      const area = kind === 'area';
      const hold = area ? holdAreaTexture : holdDecalTexture;
      const release = area ? releaseAreaTexture : releaseDecalTexture;
      const atlas = area ? areaLightAtlasTexture : decalAtlasTexture;
      const name = area
        ? 'area_light_atlas'
        : kind === 'decal'
          ? 'decal_atlas_srgb'
          : 'light_projector_atlas';
      const draw = () => frame([name]).map((use) => use.firstFrame);
      const image = player.proxy;
      hold(image);
      onTestFinished(() => {
        release(image);
        player.release();
      });
      if (kind === 'decal') decal({}, image);
      else light(kind, true, image);
      const a = source(false, false);
      const b = source(false, false);
      a.image.data!.fill(220);
      b.image.data!.fill(10);
      const size = { width: 4, height: 4 };
      player.setImage(0, { rid: a, size });
      player.setImage(1, { rid: b, size });
      player.draw(gl, 0, true, false);
      expect(draw()).toEqual([1, null]);
      const version = atlas().version;
      player.draw(gl, 0.3, true, false);
      expect(image.image).toEqual(b.image);
      expect(draw()).toEqual([1, null]);
      expect(atlas().version).toBe(version);
      release(image);
      hold(image);
      expect(draw()).toEqual([1, 3]);
      expect(atlas().version).toBeGreaterThan(version);
      expect(jobs.recorder.snapshot().summary).toMatchObject({ uploads: 0, uploadBytes: 0 });
    }
  );

  it('keeps an untracked placeholder uncredited when a projector starts playing', async () => {
    const { frame, source, light } = await setup();
    const { player, gl } = animated('one_shot = true');
    const image = player.proxy;
    holdDecalTexture(image);
    onTestFinished(() => {
      releaseDecalTexture(image);
      player.release();
    });
    light('spot', true, image);
    const draw = () => frame(['light_projector_atlas']).map((use) => use.firstFrame);
    expect(draw()).toEqual([]);
    for (const index of [0, 1]) {
      const rid = source(false, false);
      player.setImage(index, { rid, size: { width: 4, height: 4 } });
    }
    player.draw(gl, 0, true, false);
    expect(draw()).toEqual([null, null]);
    player.draw(gl, 0.3, true, false);
    expect(draw()).toEqual([null, null]);
    source();
    expect(draw()).toEqual([null, 4, null]);
  });

  it('requires a submitted draw with the correct atlas view and selected decal maps', async () => {
    const { jobs, frame, source, decal } = await setup();
    const shown = decal();
    shown.textures.normal = source();
    shown.textures.orm = source();
    shown.textures.emission = source();
    const emission = decal();
    emission.textures.emission = emission.textures.albedo;
    emission.textures.albedo = null;
    emission.textures.orm = source();
    expect(frame(['decal_atlas_srgb'], { submitted: false }).every((use) => use.firstFrame === null)).toBe(
      true
    );
    expect(frame([]).every((use) => use.firstFrame === null)).toBe(true);
    const first = frame(['decal_atlas_srgb'], { compiling: true });
    expect(first.map((use) => use.firstFrame)).toEqual([3, null, null, 3, 3, null]);
    const second = frame(['decal_atlas_srgb', 'decal_atlas']);
    expect(second.map((use) => use.firstFrame)).toEqual([3, 4, 4, 3, 3, null]);
    expect(second.slice(0, 5).every((use) => use.frameSource === 'decal-atlas')).toBe(true);
    expect(jobs.recorder.snapshot().summary).toMatchObject({ uploads: 0, uploadBytes: 0 });
  });

  it('isolates hidden, out-of-bounds, faded and masked decals until a matching draw', async () => {
    const { frame, decal, object } = await setup();
    const hidden = decal();
    hidden.visible = false;
    decal({ cull_mask: '2' });
    const distant = decal();
    distant.position.x = 2;
    decal({ distance_fade_enabled: 'true', distance_fade_begin: '1', distance_fade_length: '1' });
    const draw = () => frame(['decal_atlas_srgb']).map((use) => use.firstFrame);
    expect(draw()).toEqual([null, null, null, null]);
    hidden.visible = true;
    expect(draw()).toEqual([2, null, null, null]);
    setVisualLayers(object, 2);
    expect(draw()).toEqual([2, 3, null, null]);
    distant.position.x = 0;
    expect(draw()).toEqual([2, 3, 4, null]);
  });

  it.each(['area', 'spot', 'omni'] as const)(
    'credits only packed and applicable %s light textures',
    async (kind) => {
      const { jobs, light, frame } = await setup();
      const atlas = kind === 'area' ? 'area_light_atlas' : 'light_projector_atlas';
      const masked = light(kind);
      Object.assign(masked.userData, surfaceLightUserData({ cullMask: 2, lightsSurfaces: true }));
      const hidden = light(kind);
      hidden.visible = false;
      const distant = light(kind);
      distant.position.x = 10;
      const baked = light(kind);
      Object.assign(baked.userData, lightBakeModeUserData(BakeMode.STATIC));
      light(kind, false);
      light(kind);
      expect(frame([]).every((use) => use.firstFrame === null)).toBe(true);
      const first = frame([atlas], { baked: true });
      expect(first.map((use) => use.firstFrame)).toEqual([null, null, null, null, null, 2]);
      expect(first.at(-1)!.frameSource).toBe(kind === 'area' ? 'area-light-atlas' : 'projector-atlas');
      hidden.visible = true;
      distant.position.x = 0;
      expect(frame([atlas]).map((use) => use.firstFrame)).toEqual([null, 3, 3, 3, null, 2]);
      expect(jobs.recorder.snapshot().summary).toMatchObject({ uploads: 0, uploadBytes: 0 });
    }
  );

  it('respects the per-kind cluster limit and the projector specialisation on a shared atlas', async () => {
    const { lights, frame, light, decal } = await setup();
    decal();
    light('omni');
    for (let i = 0; i < MAX_CLUSTERED_ELEMENTS_DEFAULT; i++) {
      const nearer = new THREE.PointLight(0xffffff, 1, 5);
      nearer.matrixWorld.makeTranslation(0, 0, 2);
      lights.push(nearer);
    }
    const atlas = ['decal_atlas_srgb'];
    expect(frame(atlas).map((use) => use.firstFrame)).toEqual([1, null]);
    lights.pop();
    expect(frame(atlas, { projects: false }).map((use) => use.firstFrame)).toEqual([1, null]);
    expect(frame(atlas).map((use) => use.firstFrame)).toEqual([1, 3]);
  });
});
