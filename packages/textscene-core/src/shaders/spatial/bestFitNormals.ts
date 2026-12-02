/** Godot's best-fit normal table, which `encode24` scales a normal by before the 8-bit store. */

import * as THREE from 'three';
import { texture } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import { computePasses } from '../template/compute/computePasses.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { COMPUTE_ATLAS_SIZE, computeOriginName, computeSizeName } from '../template/compute/scatterPasses.js';
import { ownTemplateStage } from '../template/link.js';
import { readAsStored } from '../language/readAsStored.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';

/** Godot's table is 1024 texels square (`render_forward_clustered.cpp:5058-5064`). */
const TABLE_SIZE = 1024;

/** Every program reads this one R8 table, as Godot binds one. Each renderer fills it at its first draw. */
const table = new THREE.WebGLRenderTarget(TABLE_SIZE, TABLE_SIZE, {
  depthBuffer: false,
  generateMipmaps: false,
  type: THREE.UnsignedByteType,
  format: THREE.RedFormat,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
});
table.texture.name = 'BestFitNormals';

/** Written only by `fill`: the renderers whose copy of the table holds its values. */
const filledBy = new WeakSet<THREE.WebGLRenderer>();

/** The node of the template's `best_fit_normal_texture`, its rows as the compute pass stored them. */
export function bestFitNormalsNode(): TextureNode {
  const node = texture(table.texture) as unknown as TextureNode;
  readAsStored(node);
  return node;
}

/** `renderer`'s table, which the first call fills with `best_fit_normal.glsl` (`render_forward_clustered.cpp:5050-5085`). */
export function filledBestFitNormals(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (!filledBy.has(renderer)) fill(renderer);
  return table.texture;
}

function fill(renderer: THREE.WebGLRenderer): void {
  filledBy.add(renderer);
  const pass = bestFitNormalPass();
  const size = new THREE.Vector2(TABLE_SIZE, TABLE_SIZE);
  const values = {
    [computeOriginName(0)]: new THREE.Vector2(0, 0),
    [computeSizeName(0)]: size,
    [COMPUTE_ATLAS_SIZE]: size,
  };
  pass.dispatch?.([TABLE_SIZE, TABLE_SIZE, 1]);
  drawOffscreen(renderer, () => drawCompute(renderer, pass, values, table));
  pass.mesh.material.dispose();
  pass.mesh.geometry.dispose();
}

function bestFitNormalPass(): ComputeDraw {
  const passes = computePasses(ownTemplateStage('forward_clustered/best_fit_normal.glsl', 'compute', ''));
  if (passes.length !== 1)
    throw new Error(`expected one pass of best_fit_normal.glsl, found ${passes.length}`);
  return emitComputePass(passes[0]!);
}
