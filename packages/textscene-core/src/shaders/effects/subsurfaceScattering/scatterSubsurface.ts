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
  type SssParameters,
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

const mergeFor = perObject((_gl: THREE.WebGLRenderer) => specularMergeDraw());

/** The inputs of each pass over `buffers`, which a scattering writes in place. */
const passInputsFor = perObject((buffers: ScatteringBuffers) => {
  const { width, height } = buffers.shape;
  const shared = (source: THREE.WebGLRenderTarget, isVertical: boolean) => ({
    source_depth: buffers.godotDepth.texture,
    source_image: source.texture,
    'params.screen_size': new THREE.Vector2(width, height),
    'params.camera_z_far': 0,
    'params.camera_z_near': 0,
    'params.orthogonal': false,
    'params.unit_size': 0,
    'params.scale': 0,
    'params.depth_scale': 0,
    'params.vertical': isVertical,
  });
  return {
    groups: groupsOf({ width, height }),
    across: shared(buffers.diffuse, false),
    acrossImages: new Map([['dest_image', imageOf(buffers.intermediate)]]),
    down: shared(buffers.intermediate, true),
    downImages: new Map([['dest_image', imageOf(buffers.diffuse)]]),
    merge: { specular: buffers.specular.texture, diffuse: buffers.diffuse.texture },
  };
});

type PassValues = ReturnType<typeof passInputsFor>['across'];

/** @perFrame */
function writeParameters(values: PassValues, parameters: SssParameters): void {
  values['params.camera_z_far'] = parameters.camera_z_far;
  values['params.camera_z_near'] = parameters.camera_z_near;
  values['params.orthogonal'] = parameters.orthogonal;
  values['params.unit_size'] = parameters.unit_size;
  values['params.scale'] = parameters.scale;
  values['params.depth_scale'] = parameters.depth_scale;
}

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
  const parameters = sssParameters(project, buffers.shape, projection.elements);
  const inputs = passInputsFor(buffers);
  writeParameters(inputs.across, parameters);
  writeParameters(inputs.down, parameters);
  const dispatch = SCATTERINGS[project.quality](gl);
  dispatch.run(gl, inputs.groups, inputs.across, inputs.acrossImages);
  dispatch.run(gl, inputs.groups, inputs.down, inputs.downImages);
  drawCompute(gl, mergeFor(gl), inputs.merge, world);
}
