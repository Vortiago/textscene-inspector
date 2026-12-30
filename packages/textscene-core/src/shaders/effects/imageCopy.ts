import * as THREE from 'three';
import { COPY_EFFECTS_GROUP_SIZE, COPY_FLAG_SANITIZE_INF_NAN } from '../../godot/rendering/copyEffects.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { placeByGeometry, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { onlyPassFor } from '../template/compute/onlyPassFor.js';

const mipmapPassOf = onlyPassFor('effects/copy.glsl', '#define MODE_MIPMAP\n');

// Only a whole frame uses copy_to_rect, with just the sanitize flag (ss_effects.cpp:410-416).
const wholePassOf = onlyPassFor(
  'effects/copy.glsl',
  '#define MODE_SIMPLE_COPY\n',
  new Map([['params.flags', COPY_FLAG_SANITIZE_INF_NAN]])
);

// The depth copy keeps every flag clear (renderer_scene_render_rd.cpp:437, copy_effects.h:372).
const DEPTH_COPY = '#define MODE_SIMPLE_COPY_DEPTH\n';
const DEPTH_FLAGS = new Map([['params.flags', 0]]);
// A full triangle can replay without binding any vertex attributes.
const depthCopyPassOf = onlyPassFor('effects/copy.glsl', DEPTH_COPY, DEPTH_FLAGS);
const coveredDepthPassOf = onlyPassFor('effects/copy.glsl', DEPTH_COPY, DEPTH_FLAGS, placeByGeometry);

/** Copies `depth` into `target` (`copy_effects.cpp:495-530`). */
export function drawDepthCopy(
  renderer: THREE.WebGLRenderer,
  depth: THREE.Texture,
  target: THREE.WebGLRenderTarget,
  regions?: THREE.BufferGeometry
): void {
  if (!regions) return dispatchCopy(renderer, depthCopyPassOf(renderer), depth, target);
  const draw = coveredDepthPassOf(renderer);
  const whole = draw.mesh.geometry;
  draw.mesh.geometry = regions;
  try {
    dispatchCopy(renderer, draw, depth, target);
  } finally {
    draw.mesh.geometry = whole;
  }
}

/** Keeps the matching previous-frame pixels, including Godot's non-finite colour handling. */
export function drawWholeFrame(
  renderer: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  dispatchCopy(renderer, wholePassOf(renderer), source, target);
}

const groupsOver = (size: number) => Math.ceil(size / COPY_EFFECTS_GROUP_SIZE);

/** Draws the level after `source` into `target` (`copy_effects.cpp:950-982`). */
export function drawMipmap(
  renderer: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  dispatchCopy(renderer, mipmapPassOf(renderer), source, target);
}

const copySection = new THREE.Vector4();
const copyGroups = new THREE.Vector3();

/** Each invocation writes its own texel. The section and group counts follow the current target. */
function dispatchCopy(
  renderer: THREE.WebGLRenderer,
  draw: ComputeDraw,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  copySection.set(0, 0, target.width, target.height);
  copyGroups.set(groupsOver(target.width), groupsOver(target.height), 1);
  drawCompute(
    renderer,
    draw,
    { source_color: source, 'params.section': copySection, gl_NumWorkGroups: copyGroups },
    target
  );
}
