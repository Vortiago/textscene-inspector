import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { expect, it, onTestFinished } from 'vitest';
import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { projectLightProjectorFilter, projectRoughnessLimiter } from '../../parser/projectSettingsParser.js';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import type { HandlerDraw } from '../../shaders/pipeline/nodeFrameScope.js';
import { registerNodesHandler } from '../../shaders/pipeline/nodeObject.js';
import { scenePassesOf } from '../../shaders/pipeline/scenePass.js';
import { manualClock, profiledWindow, timingsOf } from '../frameProfile/frameProfile.testkit.js';
import { sceneLights } from '../../shaders/shadows/directional/lightLists.js';
import { lightSizeUserData } from '../../shaders/shadows/lightSize.js';
import {
  COLOR_PASS_LIGHTMAP,
  DIRECTIONAL_LIGHT_LIMIT,
  DRAWS_POSITIONAL_LIGHTS,
  GODOT_SHADER_QUALITY,
} from '../../shaders/spatial/packedSpecialisation.js';
import { CLUSTER_LAYOUT, ClusterLayout } from '../../shaders/template/clusterTemplate.js';
import { fitForward, specialiseSpatial } from '../../shaders/spatial/spatialBindings.js';
import { textureUnitDropOf } from '../../shaders/spatial/textureUnitFit.js';
import {
  BARE,
  EVERY_FEATURE,
  LIT_BUILDS_TIMEOUT_MS,
  samplersNow,
} from '../../shaders/spatial/textureUnitFit.testkit.js';
import { keyProgramOf } from '../../shaders/uniforms/boundMaterial.js';
import { bindLightmap } from '../lightmap/lightmapProgram.js';
import { LightmapInstance, lightmapsOf } from '../lightmap/sceneLightmaps.js';
import { publishScenePositionalLights } from '../surfaceLight/positionalSurfaceLights.js';
import { publishSceneSuns } from '../surfaceLight/surfaceLight.js';
import { CaptureRenderer } from '../testing/CaptureRenderer.js';
import { disposeSpatial, spatialSurfaceOf } from './spatialSurface.js';
import { GODOT_DEFAULT_SOURCE, surfaceShaderOf } from './surfaceShader.js';

function publish(scene: THREE.Scene) {
  const lights = sceneLights(scene);
  publishSceneSuns(scene, lights);
  publishScenePositionalLights(scene, lights);
}

async function surface(renderingMethod: string, multiply = false) {
  const captured = { current: null as THREE.WebGLRenderer | null };
  const root = await ReactThreeTestRenderer.create(<CaptureRenderer captured={captured} />);
  onTestFinished(() => root.unmount());
  const previous = window.location.href;
  window.history.replaceState(null, '', '?storedDepthRead=fetched');
  onTestFinished(() => window.history.replaceState(null, '', previous));
  const shader = surfaceShaderOf(GODOT_DEFAULT_SOURCE);
  const code = multiply ? 'shader_type spatial; render_mode blend_mul;' : shader.code;
  const result = spatialSurfaceOf(
    captured.current!,
    { ...shader, code },
    {
      renderingMethod,
      roughnessLimiter: projectRoughnessLimiter(null),
      quality: GODOT_SHADER_QUALITY,
      projectorFilter: godotTextureFilterState(projectLightProjectorFilter(null)),
    }
  );
  if (!('spatial' in result)) throw new Error(result.refusal);
  const { spatial } = result;
  onTestFinished(() => disposeSpatial(spatial));
  const { material } = spatial;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene().add(mesh);
  const handler = new WebGLNodesHandler() as WebGLNodesHandler & HandlerDraw;
  registerNodesHandler(captured.current!, handler);
  const frame = handler.nodeFrame;
  frame.camera = new THREE.PerspectiveCamera();
  frame.object = mesh;
  frame.scene = scene;
  frame.material = material;
  const key = () => keyProgramOf(frame, material, () => material.customProgramCacheKey());
  const draw = () => {
    frame.renderId++;
    spatial.drawHooks.run(frame);
  };
  return { gl: captured.current!, frame, scene, spatial, material, key, draw };
}

it('collects one scene for the program key and every draw in the list', async () => {
  const { gl, frame, scene, key, draw } = await surface('forward_plus');
  publish(scene);
  const passes = scenePassesOf(frame);
  const stats = profiledWindow(gl, manualClock().now, () => {
    passes.enter();
    try {
      key();
      draw();
      draw();
    } finally {
      passes.leave();
    }
  });
  expect(timingsOf(stats).spatialSceneReadsPerFrame).toBe(1);
  expect(timingsOf(stats).spatialBlockPacksPerFrame).toBe(3);
});

it('keeps the clear colours apart when two renderers draw the same scene at the same draw number', async () => {
  const left = await surface('forward_plus');
  const right = await surface('forward_plus');
  right.frame.scene = left.scene;
  publish(left.scene);
  const drawAt = ({ frame, gl, spatial, draw }: typeof left, colour: number) => {
    gl.setClearColor(colour);
    const passes = scenePassesOf(frame);
    passes.enter();
    try {
      draw();
      return spatial.blocks.get('scene_data_block')!.node.wordsOf(frame)!.words.slice();
    } finally {
      passes.leave();
    }
  };
  const red = drawAt(left, 0xff0000);
  const blue = drawAt(right, 0x0000ff);
  expect(red).not.toEqual(blue);
  expect(drawAt(left, 0x0000ff)).toEqual(blue);
});

it('changes the lightmap texture and program between draws that share the scene', async () => {
  const { frame, scene, material, spatial, key, draw } = await surface('forward_plus');
  publish(scene);
  const lightmap = new LightmapInstance(new THREE.Object3D());
  lightmap.atlas = new THREE.DataArrayTexture();
  lightmapsOf(scene).shown = [lightmap];
  const passes = scenePassesOf(frame);
  passes.enter();
  try {
    const bare = key();
    draw();
    const sampler = spatial.textures.get('lightmap_textures[0]')!;
    const unbound = sampler.value;
    bindLightmap(material, {
      lightmap,
      user: {
        path: '../Mesh',
        subInstance: -1,
        sliceIndex: 0,
        uvScale: { x: 0, y: 0, width: 1, height: 1 },
      },
    });
    expect(key()).not.toBe(bare);
    draw();
    expect(sampler.value).toBe(lightmap.atlas);
    bindLightmap(material, null);
    expect(key()).toBe(bare);
    draw();
    expect(sampler.value).toBe(unbound);
  } finally {
    passes.leave();
  }
});

it('inspects the Forward+ key between draws without emitting either stage again', async () => {
  const { scene, material, spatial, key, draw } = await surface('forward_plus');
  publish(scene);
  const compact = key();
  const { version, vertexNode, fragmentNode } = material;
  expect(vertexNode).toBeTruthy();
  expect(fragmentNode).toBeTruthy();
  const expectSameStages = () => {
    expect(material.vertexNode === vertexNode).toBe(true);
    expect(material.fragmentNode === fragmentNode).toBe(true);
    expect(material.version).toBe(version);
  };
  draw();
  expect(spatial.specialisations.get(CLUSTER_LAYOUT)?.value).toBe(ClusterLayout.MASKS);
  expect(spatial.specialisations.get(DIRECTIONAL_LIGHT_LIMIT.uniform)?.value).toBe(1);
  expect(spatial.specialisations.get(DRAWS_POSITIONAL_LIGHTS.uniform)?.value).toBe(false);
  expect(material.customProgramCacheKey()).toBe(compact);
  expectSameStages();
  draw();
  expectSameStages();
});

it('precompiles full lists for a mismatched frame', async () => {
  const { frame, scene, material, spatial, key, draw } = await surface('forward_plus');
  publish(scene);
  const compact = key();
  draw();
  frame.material = new THREE.MeshBasicMaterial();
  const full = key();
  expect(full).not.toBe(compact);
  expect(spatial.specialisations.get(CLUSTER_LAYOUT)?.value).toBe(ClusterLayout.LISTS);
  expect(spatial.specialisations.get(DIRECTIONAL_LIGHT_LIMIT.uniform)?.value).toBe(MAX_DIRECTIONAL_LIGHTS);
  expect(spatial.specialisations.get(DRAWS_POSITIONAL_LIGHTS.uniform)?.value).toBe(true);
  const { version } = material;
  expect(key()).toBe(full);
  expect(material.version).toBe(version);
});

it('keeps the lightmap and paired soft light of the last colour draw when precompiling', async () => {
  const { frame, scene, material, spatial, key, draw } = await surface('forward_plus');
  const light = new THREE.PointLight(0xffffff, 1, 4);
  light.userData = lightSizeUserData(1);
  scene.add(light);
  publish(scene);
  const lightmap = new LightmapInstance(new THREE.Object3D());
  lightmap.atlas = new THREE.DataArrayTexture();
  lightmapsOf(scene).shown = [lightmap];
  bindLightmap(material, {
    lightmap,
    user: {
      path: '../Mesh',
      subInstance: -1,
      sliceIndex: 0,
      uvScale: { x: 0, y: 0, width: 1, height: 1 },
    },
  });
  draw();
  const compact = material.customProgramCacheKey();
  expect(spatial.specialisations.get(COLOR_PASS_LIGHTMAP)?.value).toBe(true);
  frame.material = new THREE.MeshBasicMaterial();
  const full = key();
  expect(full).not.toBe(compact);
  const { version } = material;
  specialiseSpatial(spatial, {
    ...BARE,
    usesLightmap: true,
    pairedLights: { hasSoftShadows: true, hasProjector: false },
  });
  expect(material.customProgramCacheKey()).toBe(full);
  expect(material.version).toBe(version);
  frame.material = material;
  expect(key()).toBe(compact);
});

it('keeps the stages of a full program with decals, probes, effects and projectors', async () => {
  const { frame, material, spatial, key } = await surface('forward_plus');
  specialiseSpatial(spatial, EVERY_FEATURE);
  const full = material.customProgramCacheKey();
  const { version, vertexNode, fragmentNode } = material;
  frame.object = null;
  expect(key()).toBe(full);
  expect(material.version).toBe(version);
  expect(material.vertexNode === vertexNode).toBe(true);
  expect(material.fragmentNode === fragmentNode).toBe(true);
});

it(
  'fits a precompile with the positional atlas without taking reflections from the compact program',
  async () => {
    const { frame, material, spatial, key } = await surface('forward_plus');
    const empty = {
      ...EVERY_FEATURE,
      drawsAreaLights: false,
      pairedLights: undefined,
      heldLights: { omni: false, spot: false },
    };
    specialiseSpatial(spatial, empty);
    const compact = material.customProgramCacheKey();
    const limit = samplersNow(spatial);
    frame.camera = null;
    expect(key()).not.toBe(compact);
    const full = samplersNow(spatial);
    expect(full).toBeGreaterThan(limit);
    expect(fitForward(spatial, full, limit, () => samplersNow(spatial))).toBe(true);
    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
    const fitted = material.customProgramCacheKey();
    const { version } = material;
    expect(key()).toBe(fitted);
    expect(material.version).toBe(version);
    specialiseSpatial(spatial, empty);
    expect(textureUnitDropOf(spatial)).toBeNull();
    expect(material.customProgramCacheKey()).toBe(compact);
  },
  LIT_BUILDS_TIMEOUT_MS
);

it('reads the next scene and a newly published spot light afresh', async () => {
  const { frame, scene, material, spatial, key, draw } = await surface('forward_plus');
  const full = key();
  publish(scene);
  const compact = key();
  expect(compact).not.toBe(full);
  draw();
  frame.scene = new THREE.Scene();
  expect(key()).toBe(full);
  frame.scene = scene;
  expect(key()).toBe(compact);
  scene.add(new THREE.SpotLight());
  publish(scene);
  draw();
  expect(spatial.specialisations.get(DRAWS_POSITIONAL_LIGHTS.uniform)?.value).toBe(true);
  expect(material.customProgramCacheKey()).not.toBe(compact);
});

it.each([false, true])('keeps Compatibility lamp folds between draws with multiply %s', async (multiply) => {
  const { frame, scene, material, spatial, key, draw } = await surface('gl_compatibility', multiply);
  const full = key();
  scene.add(new THREE.PointLight());
  publish(scene);
  draw();
  const omni = key();
  expect(omni).not.toBe(full);
  const version = material.version;
  expect(material.customProgramCacheKey()).toBe(omni);
  const added = spatial.addedPassMaterial;
  expect(Boolean(added)).toBe(multiply);
  if (added) {
    frame.material = added;
    keyProgramOf(frame, added, () => added.customProgramCacheKey());
    frame.material = material;
  }
  draw();
  expect(material.version).toBe(version);
  frame.object = null;
  expect(key()).toBe(full);
});
