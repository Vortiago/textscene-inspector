import * as THREE from 'three';
import { setBuffersRead } from '../../shaders/spatial/backBuffers.js';
import { PLAIN_SAMPLER } from '../../shaders/spatial/storedSampler.js';
import { hasNodesHandler } from '../../shaders/pipeline/nodeObject.js';
import { backBufferMountOf } from '../backBuffers/SceneBackBuffers.js';
import { sceneBackBuffers } from '../backBuffers/sceneBackBufferPasses.js';
import { installNodesHandlerOnLoad } from '../canvasRenderer/canvasNodesHandler.js';
import { installedSlot, showInSlot } from '../sharedTexture.js';

/** The uniform the refraction reads Godot's `screen_texture` through (`material.cpp:1830`). */
export const SCREEN_UNIFORM = 'godotScreenTexture';

/** The frame's copy after the opaque pass: three's own copy draws the opaque list again at 4 samples. */
export const screenSlot = installedSlot(SCREEN_UNIFORM, THREE.Texture);

/** `filter_linear_mipmap, repeat_disable`, the sampler of Godot's refraction (`material.cpp:1083`). */
const SCREEN_READ = { hints: new Set(['hint_screen_texture'] as const), sampler: PLAIN_SAMPLER };

/** Gives a refracting `material` the frame's copy, which it reads in place of three's transmission. */
export function bindScreenCopy(material: THREE.Material): void {
  if (!((material as THREE.MeshPhysicalMaterial).transmission > 0)) return;
  setBuffersRead(material, SCREEN_READ);
  material.onBeforeRender = showScreenCopy;
}

// The copy's mipmaps draw node passes, which a scene of three's materials alone has not loaded yet.
function showScreenCopy(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  if (!hasNodesHandler(renderer)) {
    installNodesHandlerOnLoad(renderer, () => backBufferMountOf(scene)?.invalidate());
    return;
  }
  const color = sceneBackBuffers(scene)?.color;
  if (color) showInSlot(renderer, screenSlot, color);
}
