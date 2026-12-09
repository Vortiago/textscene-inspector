/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { int, ivec2, screenCoordinate, screenSize, textureLoad, uniform, vec4 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import {
  sssDefines,
  sssParameters,
  SSS_QUALITIES,
  type SssProjectSettings,
  type SssQuality,
} from '../../../godot/rendering/environment/subsurfaceScattering.js';
import { readAsStored } from '../../language/readAsStored.js';
import { passMesh } from '../../template/compute/emitComputePass.js';
import { drawCompute, drawPassMesh } from '../../template/compute/drawCompute.js';
import { groupsOf, imageOf } from '../dispatchShapes.js';
import { effectDispatch } from '../effectDispatch.js';
import { drawGodotDepth } from '../godotDepth.js';
import type { ScatteringBuffers } from './scatteringBuffers.js';
import { specularMergeDraw } from './specularMergeDraw.js';

const SCATTERINGS = Object.fromEntries(
  SSS_QUALITIES.map((quality) => [
    quality,
    effectDispatch('effects/subsurface_scattering.glsl', sssDefines(quality)),
  ])
) as Record<SssQuality, ReturnType<typeof effectDispatch>>;

/** Godot's diffuse buffer (`scene_forward_clustered.glsl:2967`) as the frame less the specular light. */
const diffusePassFor = perObject(() => {
  const rows = uniform(1, 'int');
  const drawnRow = int(screenSize.y.sub(screenCoordinate.y));
  const pixel = ivec2(int(screenCoordinate.x), rows.sub(1).sub(drawnRow));
  const frame = textureLoad(new THREE.Texture(), pixel);
  const specular = textureLoad(new THREE.Texture(), pixel);
  readAsStored(frame);
  readAsStored(specular);
  const mesh = passMesh(vec4(frame.xyz.sub(specular.xyz), specular.w) as unknown as Node);
  return { mesh, rows, frame: frame as TextureNode, specular: specular as TextureNode };
});

function drawDiffuse(gl: THREE.WebGLRenderer, buffers: ScatteringBuffers): void {
  const pass = diffusePassFor(gl);
  pass.rows.value = buffers.diffuse.height;
  const frame = pass.frame.value;
  const specular = pass.specular.value;
  pass.frame.value = buffers.frame.texture;
  pass.specular.value = buffers.specular.texture;
  try {
    drawPassMesh(gl, pass.mesh, buffers.diffuse);
  } finally {
    pass.frame.value = frame;
    pass.specular.value = specular;
  }
}

/** Scratch for one scattering's size. */
const frameSize = new THREE.Vector2();

const mergeFor = perObject((_gl: THREE.WebGLRenderer) => specularMergeDraw());

/** `ss_effects.cpp:1749-1815`, then `copy_effects.cpp:1440`. `projection` has no depth correction. */
export function scatterSubsurface(
  gl: THREE.WebGLRenderer,
  buffers: ScatteringBuffers,
  world: THREE.WebGLRenderTarget,
  projection: THREE.Matrix4,
  project: SssProjectSettings
): void {
  drawDiffuse(gl, buffers);
  drawGodotDepth(gl, buffers.frame.depthTexture!, buffers.godotDepth);
  const { width, height } = buffers.shape;
  const parameters = sssParameters(project, { width, height }, projection.elements);
  const dispatch = SCATTERINGS[project.quality](gl);
  const groups = groupsOf({ width, height });
  const values = {
    source_depth: buffers.godotDepth.texture,
    'params.screen_size': frameSize.fromArray(parameters.screen_size),
    'params.camera_z_far': parameters.camera_z_far,
    'params.camera_z_near': parameters.camera_z_near,
    'params.orthogonal': parameters.orthogonal,
    'params.unit_size': parameters.unit_size,
    'params.scale': parameters.scale,
    'params.depth_scale': parameters.depth_scale,
  };
  const across = { ...values, source_image: buffers.diffuse.texture, 'params.vertical': false };
  dispatch.run(gl, groups, across, new Map([['dest_image', imageOf(buffers.intermediate)]]));
  const down = { ...values, source_image: buffers.intermediate.texture, 'params.vertical': true };
  dispatch.run(gl, groups, down, new Map([['dest_image', imageOf(buffers.diffuse)]]));
  const merge = { specular: buffers.specular.texture, diffuse: buffers.diffuse.texture };
  drawCompute(gl, mergeFor(gl), merge, world);
}
