import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

type Value =
  number | boolean | { equals(other: unknown): boolean; copy(other: unknown): unknown; clone(): unknown };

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

/** Each group's block on each context, made at the group's first replay. */
const blocksOf = perObject((gl: WebGL2RenderingContext) =>
  perObject((group: UniformGroup) => newBlock(gl, group))
);

/** Whether three placed every uniform of each group, each as one value this file writes as three does. */
export function areReplayable(groups: readonly UniformGroup[]): boolean {
  for (const group of groups) {
    if (group.__size === undefined) return false;
    for (const uniform of group.uniforms) {
      if (isArrayUniform(uniform) || uniform.__data === undefined || !isWrittenAsIs(uniform.value))
        return false;
    }
  }
  return true;
}

/** Writes each changed uniform into the group's own buffer and binds it to `program`'s block. */
export function bindGroups(
  renderer: THREE.WebGLRenderer,
  groups: readonly UniformGroup[],
  program: WebGLProgram
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const state = renderer.state as unknown as BlockState;
  for (const group of groups) {
    const block = blocksOf(gl)(group);
    write(gl, block, group.uniforms as readonly PlacedUniform[]);
    state.updateUBOMapping(group, program);
    state.uniformBlockBinding(group, program, block.buffer);
  }
}

function isArrayUniform(
  uniform: PlacedUniform | readonly PlacedUniform[]
): uniform is readonly PlacedUniform[] {
  return Array.isArray(uniform) || Array.isArray((uniform as PlacedUniform).value);
}

/** A number, or a vector or matrix three copies with `toArray`; a `Matrix3` pads its columns. */
function isWrittenAsIs(value: unknown): boolean {
  if (typeof value === 'number' || typeof value === 'boolean') return true;
  const object = value as { toArray?: unknown; isMatrix3?: boolean } | null;
  return typeof object?.toArray === 'function' && object.isMatrix3 !== true;
}

function newBlock(gl: WebGL2RenderingContext, group: UniformGroup): OwnBlock {
  const buffer = gl.createBuffer()!;
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, group.__size!, gl.DYNAMIC_DRAW);
  group.addEventListener('dispose', () => gl.deleteBuffer(buffer));
  return { buffer, written: new Map() };
}

function write(gl: WebGL2RenderingContext, block: OwnBlock, uniforms: readonly PlacedUniform[]): void {
  gl.bindBuffer(gl.UNIFORM_BUFFER, block.buffer);
  for (const uniform of uniforms) {
    const value = uniform.value as Value;
    if (!hasChanged(block.written, uniform, value)) continue;
    const data = uniform.__data!;
    if (typeof value === 'number' || typeof value === 'boolean') data[0] = Number(value);
    else (value as unknown as { toArray(array: ArrayLike<number>, offset: number): void }).toArray(data, 0);
    gl.bufferSubData(gl.UNIFORM_BUFFER, uniform.__offset!, data);
  }
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
}

/** three's `hasValueChanged` for a single value (r187 `WebGLUniformsGroups.js:193-243`). */
function hasChanged(written: Map<PlacedUniform, Value>, uniform: PlacedUniform, value: Value): boolean {
  const last = written.get(uniform);
  if (typeof value === 'number' || typeof value === 'boolean') {
    if (last === value) return false;
    written.set(uniform, value);
    return true;
  }
  if (last !== undefined && value.equals(last)) return false;
  if (last === undefined) written.set(uniform, value.clone() as Value);
  else (last as Exclude<Value, number | boolean>).copy(value);
  return true;
}
