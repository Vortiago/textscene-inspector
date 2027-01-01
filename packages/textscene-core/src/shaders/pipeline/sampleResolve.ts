/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  int,
  ivec2,
  min,
  outputStruct,
  screenCoordinate,
  screenSize,
  select,
  textureLoad,
  vec4,
} from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { readAsStored } from '../language/readAsStored.js';
import { passMesh } from '../template/compute/passMesh.js';
import type { TemplatePass } from '../template/compute/drawCompute.js';

// resolve.glsl:114-183
function groupWinner(depths: readonly Node<'float'>[], start: number) {
  const group = vec4(depths[start]!, depths[start + 1]!, depths[start + 2]!, depths[start + 3]!);
  let count: Node<'vec4'> = vec4(0);
  for (const depth of depths) count = count.add(vec4(group.equal(vec4(depth))));
  const frequencies = count.toVar();
  const left = select(frequencies.y.lessThan(frequencies.x), int(start + 1), int(start));
  const right = select(frequencies.w.lessThan(frequencies.z), int(start + 3), int(start + 2));
  const x = min(frequencies.x, frequencies.y);
  const y = min(frequencies.z, frequencies.w);
  return { index: select(y.lessThan(x), right, left), least: min(x, y) };
}

function bestSample(depths: readonly Node<'float'>[]) {
  if (depths.length === 2) return select(depths[0]!.lessThan(depths[1]!), int(1), int(0));
  const first = groupWinner(depths, 0);
  if (depths.length === 4) return first.index;
  const second = groupWinner(depths, 4);
  // resolve.glsl:183
  return select(first.least.lessThan(second.least), second.index, first.index);
}

/** @notPerFrame one node graph for each sample count on a renderer */
function makeSampleResolve(samples: number): TemplatePass {
  const textures = new Map<string, TextureNode>();
  // Convert the top-left screen coordinate back to the WebGL texture row.
  const pixel = ivec2(int(screenCoordinate.x), int(screenSize.y.sub(screenCoordinate.y)));
  const inputs = Array.from({ length: samples }, (_, i) => {
    const depth = textureLoad(new THREE.DepthTexture(1, 1), pixel);
    const normal = textureLoad(new THREE.Texture(), pixel);
    readAsStored(depth);
    readAsStored(normal);
    textures.set(`depth${i}`, depth);
    textures.set(`normalRoughness${i}`, normal);
    return { depth: depth.x, normal };
  });
  // Compare in Godot depth and store three's original depth for the chosen sample.
  const best = bestSample(inputs.map((sample) => sample.depth.oneMinus())).toVar();
  let depth: Node<'float'> = inputs[0]!.depth;
  let normal: Node<'vec4'> = inputs[0]!.normal;
  for (let i = 1; i < samples; i++) {
    const use = best.equal(i);
    depth = select(use, inputs[i]!.depth, depth);
    normal = select(use, inputs[i]!.normal, normal);
  }
  const outputs = outputStruct(normal, vec4(depth, 0, 0, 0));
  const mesh = passMesh(outputs as unknown as Node);
  mesh.material.name = 'SampleResolve';
  return { mesh, textures, uniforms: new Map() };
}

/** Each renderer's sample resolve, one per sample count, as the count shapes its program. */
const sampleResolvesOf = perObject((_renderer: THREE.WebGLRenderer) => new Map<number, TemplatePass>());

/**
 * The pass resolving the separate depths and normal-roughness textures of this renderer.
 * @perFrame
 */
export function sampleResolveOf(renderer: THREE.WebGLRenderer, samples: number): TemplatePass {
  const resolves = sampleResolvesOf(renderer);
  let resolve = resolves.get(samples);
  if (!resolve) {
    resolve = makeSampleResolve(samples);
    resolves.set(samples, resolve);
  }
  return resolve;
}
