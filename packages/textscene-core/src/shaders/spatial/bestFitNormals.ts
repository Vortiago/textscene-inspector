import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { drawCompute } from '../template/compute/drawCompute.js';
import { onlyPassFor } from '../template/compute/onlyPassFor.js';
import { COMPUTE_ATLAS_SIZE, computeOriginName, computeSizeName } from '../template/compute/scatterPasses.js';
import { readAsStored } from '../language/readAsStored.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { shaderUvTexture } from '../uniforms/shaderUvTexture.js';
import { bestFitNormalsTable, filledBestFitNormalsTable } from '../pipeline/bestFitNormalsTable.js';
import { BEST_FIT_NORMALS_SIZE } from '../../godot/rendering/forwardClustered.js';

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

function fill(renderer: THREE.WebGLRenderer, table: THREE.WebGLRenderTarget): void {
  const pass = bestFitNormalPassOf(renderer);
  const size = new THREE.Vector2(BEST_FIT_NORMALS_SIZE, BEST_FIT_NORMALS_SIZE);
  const values = {
    [computeOriginName(0)]: new THREE.Vector2(0, 0),
    [computeSizeName(0)]: size,
    [COMPUTE_ATLAS_SIZE]: size,
  };
  pass.dispatch?.([BEST_FIT_NORMALS_SIZE, BEST_FIT_NORMALS_SIZE, 1]);
  drawOffscreen(renderer, () => drawCompute(renderer, pass, values, table));
  pass.mesh.material.dispose();
  pass.mesh.geometry.dispose();
}
