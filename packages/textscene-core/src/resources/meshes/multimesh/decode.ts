/**
 * A MultiMesh's property bag as the rendering server holds it after the scene loader sets each
 * property in file order (`scene/resources/multimesh.cpp`, the Forward+ storage in
 * `renderer_rd/storage_rd/mesh_storage.cpp`). Order matters: `instance_count` reallocates the
 * buffer, and the format setters refuse once it is positive. No THREE.
 */

import { parseNonEmptyAabb } from '../../../parser/valueParsers.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import { fileBoolArgument, fileInt32Argument } from '../../../godot/variant/variantParser.js';
import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { MultiMeshTransformFormat } from '../../../godot/scene/multiMesh.js';
import type { Aabb } from '../../../godot/math/aabb.js';
import { classExists } from '../../../godot/classdb/classBaseTypes.js';
import { readVariant, type VariantReading } from '../../../godot/variant/strToVar.js';
import { SECTION_READING } from '../../../godot/variant/tagReader.js';
import { assignedArray, castVariant } from '../../../godot/variant/variantCast.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import type { PackedNumberType } from '../../../godot/variant/variantValue.js';
import { NO_FLOATS } from '../../shapes/packedArray.js';
import {
  instanceLayout,
  TRANSFORM_FLOATS,
  VEC4_FLOATS,
  type InstanceLayout,
  type MultiMeshData,
} from './types.js';

/** The server's MultiMesh state that its box depends on. */
class MultiMeshState {
  format: number = MultiMeshTransformFormat.TRANSFORM_2D;
  usesColors = false;
  usesCustomData = false;
  instances = 0;
  /** The server's visible count, -1 for all (`mesh_storage.cpp:2183-2215`). */
  visibleInstances = -1;
  customAabb: Aabb | null = null;
  mesh: string | undefined;
  private meshKey: string | undefined;
  /** The buffer once `multimesh_set_buffer` has set it. */
  buffer: Float32Array | null = null;
  /** The CPU copy the per-instance setters make (`_multimesh_make_local`, `:1716-1749`). */
  dataCache: Float32Array | null = null;
  isBoxDirty = false;
  boundedTransforms = new Float32Array(0);

  constructor(
    private readonly keyOfMesh: (ref: string) => string,
    readonly reading: VariantReading
  ) {}

  /** `multimesh_instance_set_color` and its custom data twin read these offsets (`mesh_storage.cpp:1976-2020`). */
  get layout(): InstanceLayout {
    return instanceLayout(
      this.format === MultiMeshTransformFormat.TRANSFORM_3D,
      this.usesColors,
      this.usesCustomData
    );
  }

  get stride(): number {
    return this.layout.stride;
  }

  /** The buffer the server ends with: the CPU copy, else the set buffer, else null for zeros. */
  get endBuffer(): Float32Array | null {
    return this.dataCache ?? this.buffer;
  }

  /** `multimesh_allocate_data` (`mesh_storage.cpp:1543-1598`). */
  allocate(instances: number): void {
    if (instances === this.instances) return;
    this.instances = instances;
    this.buffer = null;
    this.dataCache = null;
    this.isBoxDirty = false;
    this.boundedTransforms = new Float32Array(0);
    this.visibleInstances = Math.min(this.visibleInstances, instances);
  }

  makeLocal(): Float32Array {
    this.dataCache ??= this.buffer ? this.buffer.slice() : new Float32Array(this.instances * this.stride);
    return this.dataCache;
  }

  /** `multimesh_set_mesh` (`mesh_storage.cpp:1662-1714`). */
  setMesh(value: string): void {
    this.mesh = heldResource(value);
    const meshKey = this.mesh === undefined ? undefined : this.keyOfMesh(this.mesh);
    if (meshKey === this.meshKey) return;
    this.meshKey = meshKey;
    if (this.instances === 0) return;
    if (this.dataCache) this.isBoxDirty = true;
    else if (this.buffer) this.bound(this.buffer, this.instances);
  }

  /** `_multimesh_re_create_aabb` (`mesh_storage.cpp:1831-1874`), over the first `count` instances. */
  bound(data: Float32Array, count: number): void {
    if (this.mesh === undefined || this.customAabb) return;
    const bounded = new Float32Array(count * TRANSFORM_FLOATS);
    for (let i = 0; i < count; i++) {
      const at = i * this.stride;
      const row = bounded.subarray(i * TRANSFORM_FLOATS, (i + 1) * TRANSFORM_FLOATS);
      if (this.format === MultiMeshTransformFormat.TRANSFORM_3D)
        row.set(data.subarray(at, at + TRANSFORM_FLOATS));
      else boundTransform2D(row, data, at);
    }
    this.boundedTransforms = bounded;
  }

  /** `_update_dirty_multimeshes` (`mesh_storage.cpp:2253-2304`), which the box read runs first. */
  settle(): void {
    if (!this.dataCache || !this.isBoxDirty) return;
    this.isBoxDirty = false;
    this.bound(this.dataCache, this.visibleInstances >= 0 ? this.visibleInstances : this.instances);
  }
}

/**
 * The 2D read of `_multimesh_re_create_aabb` (`mesh_storage.cpp:1856-1865`): rows 0 and 1 from the
 * buffer without their z columns, and row 2 of an identity `Transform3D`. `row` starts zeroed.
 */
function boundTransform2D(row: Float32Array, data: Float32Array, at: number): void {
  row[0] = data[at]!;
  row[1] = data[at + 1]!;
  row[3] = data[at + 3]!;
  row[4] = data[at + 4]!;
  row[5] = data[at + 5]!;
  row[7] = data[at + 7]!;
  row[10] = 1;
}

type Setter = (state: MultiMeshState, value: string) => void;

/** Each property's setter, as `multimesh.cpp` and the server's storage apply it. */
const SETTERS: Readonly<Record<string, Setter>> = {
  // `multimesh.cpp:337-358`: the format setters refuse once there are instances.
  transform_format(state, value) {
    if (state.instances === 0) state.format = fileInt32Argument(value) ?? state.format;
  },
  use_colors(state, value) {
    if (state.instances === 0) state.usesColors = fileBoolArgument(value, state.reading);
  },
  use_custom_data(state, value) {
    if (state.instances === 0) state.usesCustomData = fileBoolArgument(value, state.reading);
  },
  custom_aabb(state, value) {
    state.customAabb = parseNonEmptyAabb(value, 'MultiMesh.custom_aabb');
  },
  instance_count(state, value) {
    const count = fileInt32Argument(value);
    if (count !== undefined && count >= 0) state.allocate(count);
  },
  visible_instance_count: setVisibleInstances,
  mesh(state, value) {
    state.setMesh(value);
  },
  buffer: setBuffer,
  transform_array: setTransforms3D,
  transform_2d_array: setTransforms2D,
  color_array(state, value) {
    if (state.usesColors) setPerInstanceVec4(state, value, state.layout.colourOffset);
  },
  custom_data_array(state, value) {
    if (state.usesCustomData) setPerInstanceVec4(state, value, state.layout.customOffset);
  },
};

/** `multimesh.cpp:241-246` and `multimesh_set_visible_instances` (`mesh_storage.cpp:2183-2211`). */
function setVisibleInstances(state: MultiMeshState, value: string): void {
  const count = fileInt32Argument(value);
  if (count === undefined || count < -1 || count > state.instances) return;
  if (count === state.visibleInstances) return;
  if (state.dataCache) state.isBoxDirty = true;
  state.visibleInstances = count;
}

function readPackedSlot(value: string, type: PackedNumberType, reading: VariantReading): Float32Array {
  const parsed = readVariant(value, reading);
  if ('error' in parsed) throw new Error(parsed.error);
  const packed = castVariant(assignedArray(parsed.value), type);
  return packed.type === type ? new Float32Array(packed.value) : NO_FLOATS;
}

/** `MultiMesh::set_buffer` (`multimesh.cpp:197-208`) and `multimesh_set_buffer` (`mesh_storage.cpp:2102-2153`). */
function setBuffer(state: MultiMeshState, value: string): void {
  if (state.instances === 0) return;
  const buffer = readPackedSlot(value, VARIANT_TYPE.PACKED_FLOAT32_ARRAY, state.reading);
  if (buffer.length !== state.stride * state.instances) return;
  state.buffer = buffer;
  if (state.dataCache) {
    state.dataCache = buffer.slice();
    state.isBoxDirty = true;
  } else {
    state.bound(buffer, state.instances);
  }
}

/** The 3.x `transform_array` (`multimesh.cpp:38-60`), through `multimesh_instance_set_transform`. */
function setTransforms3D(state: MultiMeshState, value: string): void {
  if (state.format !== MultiMeshTransformFormat.TRANSFORM_3D) return;
  const vectors = readPackedSlot(value, VARIANT_TYPE.PACKED_VECTOR3_ARRAY, state.reading);
  const count = Math.floor(vectors.length / 3 / 4);
  if (count !== state.instances || count === 0) return;
  const cache = state.makeLocal();
  for (let i = 0; i < count; i++) {
    // Four vectors per instance: the basis rows, then the origin.
    const from = i * 12;
    for (let row = 0; row < 3; row++) {
      const to = i * state.stride + row * 4;
      cache[to] = vectors[from + row * 3]!;
      cache[to + 1] = vectors[from + row * 3 + 1]!;
      cache[to + 2] = vectors[from + row * 3 + 2]!;
      cache[to + 3] = vectors[from + 9 + row]!;
    }
  }
  state.isBoxDirty = true;
}

/** The 3.x `transform_2d_array` (`multimesh.cpp:88-108`), through `mesh_storage.cpp:1913-1938`. */
function setTransforms2D(state: MultiMeshState, value: string): void {
  if (state.format !== MultiMeshTransformFormat.TRANSFORM_2D) return;
  const vectors = readPackedSlot(value, VARIANT_TYPE.PACKED_VECTOR2_ARRAY, state.reading);
  const count = Math.floor(vectors.length / 2 / 3);
  if (count !== state.instances || count === 0) return;
  const cache = state.makeLocal();
  for (let i = 0; i < count; i++) {
    // Three vectors per instance: the x and y columns, then the origin.
    const from = i * 6;
    const to = i * state.stride;
    cache[to] = vectors[from]!;
    cache[to + 1] = vectors[from + 2]!;
    cache[to + 2] = 0;
    cache[to + 3] = vectors[from + 4]!;
    cache[to + 4] = vectors[from + 1]!;
    cache[to + 5] = vectors[from + 3]!;
    cache[to + 6] = 0;
    cache[to + 7] = vectors[from + 5]!;
  }
  state.isBoxDirty = true;
}

/**
 * The 3.x `color_array` and `custom_data_array` (`multimesh.cpp:136-180`): four floats for each
 * instance, written at `offset` of its row in the CPU copy. They never reach the box.
 */
function setPerInstanceVec4(state: MultiMeshState, value: string, offset: number): void {
  const vectors = readPackedSlot(value, VARIANT_TYPE.PACKED_COLOR_ARRAY, state.reading);
  if (vectors.length === 0 || vectors.length / VEC4_FLOATS !== state.instances) return;
  const cache = state.makeLocal();
  for (let i = 0; i < state.instances; i++) {
    cache.set(vectors.subarray(i * VEC4_FLOATS, (i + 1) * VEC4_FLOATS), i * state.stride + offset);
  }
}

/**
 * The state a MultiMesh's box reads, from its properties in file order. Throws on a packed array
 * this cannot read, which the caller takes as a box it does not know.
 */
export function decodeMultiMesh(
  properties: Readonly<Record<string, string>>,
  meshKey: (ref: string) => string = (ref) => ref,
  reading: VariantReading = SECTION_READING
): MultiMeshData {
  const state = new MultiMeshState(meshKey, { classExists, ...reading });
  for (const [key, value] of propertyWrites(properties)) {
    if (Object.hasOwn(SETTERS, key)) SETTERS[key]!(state, value);
  }
  const buffer = state.endBuffer;
  if (buffer && !buffer.every(Number.isFinite))
    throw new Error('MultiMesh buffer contains a non-finite number');
  state.settle();
  return {
    customAabb: state.customAabb,
    mesh: state.mesh,
    boundedTransforms: state.boundedTransforms,
    drawn: {
      transformFormat: state.format,
      usesColors: state.usesColors,
      usesCustomData: state.usesCustomData,
      count: state.visibleInstances >= 0 ? state.visibleInstances : state.instances,
      buffer,
    },
  };
}
