import * as THREE from 'three';
import { setBuffersRead } from '../../shaders/spatial/buffersRead.js';
import { PLAIN_SAMPLERS } from '../../shaders/spatial/storedSampler.js';
import { hasNodesHandler } from '../../shaders/pipeline/nodeObject.js';
import { memoisedImport } from '../../resources/memoisedImport.js';
import { backBufferMountOf } from '../backBuffers/SceneBackBuffers.js';
import { installNodesHandlerOnLoad } from '../canvasRenderer/canvasNodesHandler.js';
import { showInSlot } from '../sharedTexture.js';
import { installedSlot } from '../../shaders/uniforms/sharedTexture.js';
import { coverOneSampleTarget } from '../materials/godotAlphaAntialiasing.js';

/** The uniform the refraction reads Godot's `screen_texture` through (`material.cpp:1830`). */
export const SCREEN_UNIFORM = 'godotScreenTexture';

/** The frame's copy after the opaque pass: three's own copy draws the opaque list again at 4 samples. */
export const screenSlot = installedSlot(SCREEN_UNIFORM, THREE.Texture);

/** `filter_linear_mipmap, repeat_disable`, the sampler of Godot's refraction (`material.cpp:1083`). */
const SCREEN_READ = { hints: new Set(['hint_screen_texture'] as const), samplers: PLAIN_SAMPLERS };

/** Gives a refracting `material` the frame's copy, which it reads in place of three's transmission. */
export function bindScreenCopy(material: THREE.Material): void {
  if (!((material as THREE.MeshPhysicalMaterial).transmission > 0)) return;
  setBuffersRead(material, SCREEN_READ);
  const hook = material.onBeforeRender;
  if (hook === showScreenCopy || hook === coverAndShowScreenCopy) return;
  material.onBeforeRender = hook === coverOneSampleTarget ? coverAndShowScreenCopy : showScreenCopy;
}

/** An alpha-antialiased refracting surface's hook: its sample cover, then the frame's copy. */
function coverAndShowScreenCopy(
  this: THREE.Material,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene
): void {
  coverOneSampleTarget.call(this, renderer);
  showScreenCopy(renderer, scene);
}

/** Imported by the first refracting draw, which keeps the copy's compute templates off the first paint. */
const loadBackBufferPasses = memoisedImport(() => import('../backBuffers/sceneBackBufferPasses.js'));

function showScreenCopy(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  const passes = loadBackBufferPasses.state();
  // A failed import leaves the slot's default, as a scene with no back buffers mounted does.
  if (passes === 'failed') return;
  if (!hasNodesHandler(renderer) || passes === 'loading') return loadCopyPasses(renderer, scene);
  const color = passes.module.sceneBackBuffers(scene)?.color;
  if (color) showInSlot(renderer, screenSlot, color);
}

/**
 * Loads the node passes the copy's mipmaps draw, which a scene of three's materials alone lacks.
 * @notPerFrame it runs only until the passes have loaded
 */
function loadCopyPasses(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  const redraw = () => backBufferMountOf(scene)?.invalidate();
  if (!hasNodesHandler(renderer)) installNodesHandlerOnLoad(renderer, redraw);
  // `showScreenCopy` reads a failure from the import's state, so the promise drops it.
  loadBackBufferPasses().then(redraw, () => undefined);
}
