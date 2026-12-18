/**
 * A particle buffer as three draws it: each particle an instance of the mesh, with its
 * transform, its colour and its custom data. The buffer holds Godot's 3×4 rows, whose bottom row
 * the scene shader fills with `(0, 0, 0, 1)` (`scene_forward_clustered.glsl:320`), so a never-born
 * particle's zero transform sits at the emitter's origin.
 */

import { MATRIX_FLOATS, VEC4_FLOATS } from '../../../resources/meshes/multimesh/types';
import { colouredInstances } from '../../../r3f/surfacedMeshDrawer/colouredInstances';
import type { MeshInstances } from '../../../r3f/surfacedMeshDrawer/meshInstances';
import type { InstanceArrays } from '../../../resources/meshes/multimesh';
import type { LiveRows } from './liveRows';
import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from './particleBuffer';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import { particleRows, type MultiMeshFormat } from '../../../godot/scene/multiMesh.js';

/** The particle count of `buffer`. */
function particleCount(buffer: Float32Array): number {
  return buffer.length / PARTICLE_INSTANCE_FLOATS;
}

/** `live` as the instances the surfaced mesh drawer draws a mesh at, a row each, in `format`. */
export function particleInstances(live: LiveRows, format: MultiMeshFormat): MeshInstances {
  const arrays = keptArrays(particleCount(live.rows));
  return liveInstances(arrays, () => writeArrays(arrays, live.rows, 1), live, format);
}

/** An instance a section, or a particle for `particle_trails` (render_forward_clustered.cpp:597). */
export function trailInstances(live: LiveRows, trailSteps: number): MeshInstances {
  const format = particleRows(trailSteps);
  const sections = keptArrays(particleCount(live.rows));
  const heads = keptArrays(particleCount(live.rows) / trailSteps);
  return {
    ...liveInstances(sections, () => writeArrays(sections, live.rows, 1), live, format),
    perParticle: liveInstances(heads, () => writeArrays(heads, live.rows, trailSteps), live, format),
  };
}

/** Instances whose own attributes `arraysOf` fills, and whose draw reads every row of `live`. */
function liveInstances(
  arrays: InstanceArrays,
  arraysOf: () => InstanceArrays,
  live: LiveRows,
  format: MultiMeshFormat
): MeshInstances {
  return {
    ...colouredInstances(arrays.matrices.length / MATRIX_FLOATS, arraysOf, { format, rows: () => live.rows }),
    frameVersion: () => live.version,
  };
}

/** Arrays for `count` instances, which each write of a live buffer fills again. */
function keptArrays(count: number): InstanceArrays {
  return {
    matrices: new Float32Array(count * MATRIX_FLOATS),
    colours: new Float32Array(count * VEC4_FLOATS),
    customs: new Float32Array(count * VEC4_FLOATS),
  };
}

/**
 * Fills each instance of `arrays` from every `rowStep`-th row of `buffer`.
 * @perFrame
 */
function writeArrays(arrays: InstanceArrays, buffer: Float32Array, rowStep: number): InstanceArrays {
  const count = arrays.matrices.length / MATRIX_FLOATS;
  for (let instance = 0; instance < count; instance++) {
    const at = instance * rowStep * PARTICLE_INSTANCE_FLOATS;
    writeMatrix(arrays.matrices, instance * MATRIX_FLOATS, buffer, at);
    copyLanes(arrays.colours, instance * VEC4_FLOATS, buffer, at + PARTICLE_COLOR_OFFSET);
    copyLanes(arrays.customs, instance * VEC4_FLOATS, buffer, at + PARTICLE_CUSTOM_OFFSET);
  }
  return arrays;
}

/** The rows of a particle's 3×4 transform, then the fixed last row of its matrix. */
const TRANSFORM_ROWS = 3;
const MATRIX_SIZE = 4;

/**
 * The 3×4 transform at `at` as a column-major matrix, not through `Matrix4.set`, which boxes 16 floats.
 * @perFrame
 */
function writeMatrix(matrices: Float32Array, to: number, buffer: Float32Array, at: number): void {
  for (let column = 0; column < MATRIX_SIZE; column++) {
    for (let row = 0; row < TRANSFORM_ROWS; row++)
      matrices[to + column * MATRIX_SIZE + row] = buffer[at + row * MATRIX_SIZE + column]!;
    matrices[to + column * MATRIX_SIZE + TRANSFORM_ROWS] = column === TRANSFORM_ROWS ? 1 : 0;
  }
}

/**
 * Indexed, not `subarray`: no view object per particle per frame.
 * @perFrame
 */
function copyLanes(into: Float32Array, at: number, from: Float32Array, fromAt: number): void {
  for (let lane = 0; lane < VEC4_FLOATS; lane++) into[at + lane] = from[fromAt + lane]!;
}
