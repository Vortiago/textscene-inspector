import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { allocated } from '../uniforms/uniformBuffer.js';
import { deletionOf, restoresOf } from '../contextRestores.js';

type Scalar = number | boolean;
type Vector = {
  equals(other: unknown): boolean;
  copy(other: unknown): unknown;
  clone(): unknown;
  toArray(array: ArrayLike<number>, offset: number): void;
};
type Value = Scalar | Vector;

/** A uniform after three's `prepareUniformsGroup` (r187 `WebGLUniformsGroups.js:262-264`). */
interface PlacedUniform {
  readonly value: unknown;
  readonly __offset?: number;
  readonly __data?: Float32Array | Int32Array | Uint32Array;
}

/** A node material's uniform group (r187 `WebGLNodesHandler.js:560-590`). */
export interface UniformGroup {
  readonly name: string;
  readonly uniforms: readonly (PlacedUniform | readonly PlacedUniform[])[];
  readonly __size?: number;
  addEventListener(type: 'dispose', listener: () => void): void;
}

/** The state calls that map a block to its binding point (r187 `WebGLState.js:1166-1206`). */
interface BlockState {
  updateUBOMapping(group: UniformGroup, program: WebGLProgram): void;
  uniformBlockBinding(group: UniformGroup, program: WebGLProgram, buffer: WebGLBuffer): void;
}

interface OwnBlock {
  readonly buffer: WebGLBuffer;
  readonly written: Map<PlacedUniform, Value>;
}

/** Each group's block on each context, made at the group's first replay and again after a restore. */
const blocksOf = perObject(
  (gl: WebGL2RenderingContext) => perObject((group: UniformGroup) => newBlock(gl, group)),
  { stamp: (gl) => restoresOf(gl).count }
);

/**
 * Whether three placed every uniform of each group, each as one value this file writes as three does.
 * @perFrame
 */
export function areReplayable(groups: readonly UniformGroup[]): boolean {
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g]!;
    if (group.__size === undefined) return false;
    for (let u = 0; u < group.uniforms.length; u++) {
      const uniform = group.uniforms[u]!;
      if (isArrayUniform(uniform) || uniform.__data === undefined || !isWrittenAsIs(uniform.value))
        return false;
    }
  }
  return true;
}

/**
 * Writes each changed uniform into the group's own buffer and binds it to `program`'s block.
 * @perFrame
 */
export function bindGroups(
  renderer: THREE.WebGLRenderer,
  gl: WebGL2RenderingContext,
  groups: readonly UniformGroup[],
  program: WebGLProgram
): void {
  const state = renderer.state as unknown as BlockState;
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g]!;
    const block = blocksOf(gl)(group);
    write(gl, block, group.uniforms as readonly PlacedUniform[]);
    state.updateUBOMapping(group, program);
    state.uniformBlockBinding(group, program, block.buffer);
  }
}

/** @perFrame */
function isArrayUniform(
  uniform: PlacedUniform | readonly PlacedUniform[]
): uniform is readonly PlacedUniform[] {
  return Array.isArray(uniform) || Array.isArray((uniform as PlacedUniform).value);
}

/**
 * A number, or a vector or matrix three copies with `toArray`; a `Matrix3` pads its columns.
 * @perFrame
 */
function isWrittenAsIs(value: unknown): boolean {
  if (isScalar(value)) return true;
  const object = value as { toArray?: unknown; isMatrix3?: boolean } | null;
  return typeof object?.toArray === 'function' && object.isMatrix3 !== true;
}

const isScalar = (value: unknown): value is Scalar => typeof value === 'number' || typeof value === 'boolean';

/** @notPerFrame a group gets its block once, at its first replay */
function newBlock(gl: WebGL2RenderingContext, group: UniformGroup): OwnBlock {
  const buffer = allocated(gl, group.__size!);
  group.addEventListener('dispose', deletionOf(gl, 'deleteBuffer', buffer));
  return { buffer, written: new Map() };
}

/** @perFrame */
function write(gl: WebGL2RenderingContext, block: OwnBlock, uniforms: readonly PlacedUniform[]): void {
  let isBound = false;
  for (let u = 0; u < uniforms.length; u++) {
    const uniform = uniforms[u]!;
    const value = uniform.value as Value;
    if (!hasChanged(block.written, uniform, value)) continue;
    const data = uniform.__data!;
    if (isScalar(value)) data[0] = Number(value);
    else value.toArray(data, 0);
    if (!isBound) gl.bindBuffer(gl.UNIFORM_BUFFER, block.buffer);
    isBound = true;
    gl.bufferSubData(gl.UNIFORM_BUFFER, uniform.__offset!, data);
  }
  if (isBound) gl.bindBuffer(gl.UNIFORM_BUFFER, null);
}

/**
 * three's `hasValueChanged` for a single value (r187 `WebGLUniformsGroups.js:193-243`).
 * @perFrame
 */
function hasChanged(written: Map<PlacedUniform, Value>, uniform: PlacedUniform, value: Value): boolean {
  const last = written.get(uniform);
  if (isScalar(value)) {
    if (last === value) return false;
    written.set(uniform, value);
    return true;
  }
  if (last !== undefined && value.equals(last)) return false;
  if (last === undefined) written.set(uniform, value.clone() as Value);
  else (last as Vector).copy(value);
  return true;
}
