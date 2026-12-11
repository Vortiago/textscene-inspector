import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { drawCompute } from '../template/compute/drawCompute.js';
import { onlyPassFor } from '../template/compute/onlyPassFor.js';
import { readAsStored } from '../language/readAsStored.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { shaderUvTexture } from '../uniforms/shaderUvTexture.js';
import {
  bestFitNormalsTable,
  filledBestFitNormalsTable,
  setBestFitNormalsFill,
} from '../pipeline/bestFitNormalsTable.js';

const bestFitNormalPassOf = onlyPassFor('forward_clustered/best_fit_normal.glsl');

/** The node of the template's `best_fit_normal_texture`, its rows as the compute pass stored them. */
export function bestFitNormalsNode(): TextureNode {
  const node = shaderUvTexture(bestFitNormalsTable.texture);
  readAsStored(node);
  return node;
}

/** `renderer`'s table, which its first call fills (`render_forward_clustered.cpp:5050-5085`). */
export function filledBestFitNormals(renderer: THREE.WebGLRenderer): THREE.Texture {
  return filledBestFitNormalsTable(renderer, (table) => fill(renderer, table));
}

/** The pass stores at its invocation's texel, so it draws a fragment per texel of the table. */
function fill(renderer: THREE.WebGLRenderer, table: THREE.WebGLRenderTarget): void {
  const pass = bestFitNormalPassOf(renderer);
  drawOffscreen(renderer, () => drawCompute(renderer, pass, {}, table));
  pass.mesh.material.dispose();
  pass.mesh.geometry.dispose();
}

setBestFitNormalsFill(fill);
