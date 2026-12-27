import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { NodeFrame } from 'three/webgpu';
import { expect, it, onTestFinished } from 'vitest';
import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { projectLightProjectorFilter, projectRoughnessLimiter } from '../../parser/projectSettingsParser.js';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter.js';
import { sceneLights } from '../../shaders/shadows/directional/lightLists.js';
import {
  DIRECTIONAL_LIGHT_LIMIT,
  DRAWS_POSITIONAL_LIGHTS,
  GODOT_SHADER_QUALITY,
} from '../../shaders/spatial/packedSpecialisation.js';
import { CLUSTER_MASKS } from '../../shaders/spatial/sceneElements.js';
import { keyProgramOf } from '../../shaders/uniforms/boundMaterial.js';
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
  const frame = new NodeFrame();
  frame.camera = new THREE.PerspectiveCamera();
  frame.object = mesh;
  frame.scene = scene;
  frame.material = material;
  const key = () => keyProgramOf(frame, material, () => material.customProgramCacheKey());
  const draw = () => {
    frame.renderId++;
    spatial.drawHooks.run(frame);
  };
  return { frame, scene, spatial, material, key, draw };
}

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
  expect(spatial.specialisations.get(CLUSTER_MASKS)?.value).toBe(true);
  expect(spatial.specialisations.get(DIRECTIONAL_LIGHT_LIMIT.uniform)?.value).toBe(1);
  expect(spatial.specialisations.get(DRAWS_POSITIONAL_LIGHTS.uniform)?.value).toBe(false);
  expect(material.customProgramCacheKey()).toBe(compact);
  expectSameStages();
  draw();
  expectSameStages();
});

it('precompiles full lists for a mismatched frame and reads the next scene afresh', async () => {
  const { frame, scene, material, spatial, key, draw } = await surface('forward_plus');
  publish(scene);
  const compact = key();
  draw();
  frame.material = new THREE.MeshBasicMaterial();
  const full = key();
  expect(full).not.toBe(compact);
  expect(spatial.specialisations.get(CLUSTER_MASKS)?.value).toBe(false);
  expect(spatial.specialisations.get(DIRECTIONAL_LIGHT_LIMIT.uniform)?.value).toBe(MAX_DIRECTIONAL_LIGHTS);
  expect(spatial.specialisations.get(DRAWS_POSITIONAL_LIGHTS.uniform)?.value).toBe(true);
  frame.material = material;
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
