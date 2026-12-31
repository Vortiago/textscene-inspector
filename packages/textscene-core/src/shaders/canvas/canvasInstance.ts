import { perObject } from '@textscene/utils/perObject';
import * as THREE from 'three';
import { srgbToLinearColorInto } from '../../godot/math/color.js';
import { multiplyColorInto, type Rgba } from '../../godot/math/math.js';
import type { Transform2DColumns } from '../../godot/math/transform2d.js';
import { CANVAS_INSTANCE_DATA_BYTES } from '../../godot/rendering/canvasRenderer.js';

/** What a command reads from the item that holds it and from the render target it draws to. */
export interface CanvasItemDraw {
  /** The item's transform into the canvas, `Item::final_transform`. */
  readonly transform: Transform2DColumns;
  /** The item's modulate times its parents', times its self modulate: `Item::final_modulate`. */
  readonly finalModulate: Rgba;
  /** Whether the render target keeps colours linear, `Viewport.use_hdr_2d`: `use_linear_colors`. */
  readonly usesLinearColors?: boolean;
  /** The item's first slot in the global uniform buffer, `instance_allocated_shader_uniforms_offset`. */
  readonly instanceUniformsLocation?: number;
}

export const WHITE: Rgba = Object.freeze({ r: 1, g: 1, b: 1, a: 1 });

/** Float offset of `InstanceData::world`, the item transform's six floats. */
const WORLD = 0;

/** Float offset of `InstanceData::flags`, after the union. */
export const FLAGS = 26;

/** Float offset of `InstanceData::instance_uniforms_ofs`. */
const INSTANCE_UNIFORMS_OFS = 27;

/** An item with no instance uniforms: `instance_allocated_shader_uniforms_offset` of -1, as a uint. */
export const NO_INSTANCE_UNIFORMS = 0xffffffff;

/** One record: its bytes, and the float and word views a command writes through. */
export interface InstanceRecord {
  readonly bytes: ArrayBuffer;
  readonly floats: Float32Array;
  readonly words: Uint32Array;
}

/**
 * `template_instance` of an item with no light (`renderer_canvas_render_rd.cpp:2351-2356`).
 * @perFrame
 */
export function instanceRecord(item: CanvasItemDraw): InstanceRecord {
  const record = new WritableRecord();
  record.setItem(item);
  return record;
}

// A prototype method keeps the web build from creating a function on each batch write.
class WritableRecord implements InstanceRecord {
  readonly bytes = new ArrayBuffer(CANVAS_INSTANCE_DATA_BYTES);
  readonly floats = new Float32Array(this.bytes);
  readonly words = new Uint32Array(this.bytes);

  /** @perFrame */
  setItem(item: CanvasItemDraw): void {
    writeWorld(this.floats, WORLD, item.transform);
    this.words[INSTANCE_UNIFORMS_OFS] = instanceUniformsWord(item);
  }
}

/**
 * `instance_uniforms_ofs`: -1 as a uint for an item with no instance uniforms.
 * @perFrame
 */
export function instanceUniformsWord({ instanceUniformsLocation = -1 }: CanvasItemDraw): number {
  // The shared constant, not `>>> 0`: V8 boxes each unsigned result over 2^31.
  return instanceUniformsLocation < 0 ? NO_INSTANCE_UNIFORMS : instanceUniformsLocation;
}

/** `_update_transform_2d_to_mat2x3` (`renderer_canvas_render_rd.cpp:76`): the axes, then the origin. */
function writeWorld(lanes: Float32Array, offset: number, { a, b, c, d, tx, ty }: Transform2DColumns): void {
  lanes[offset] = a;
  lanes[offset + 1] = b;
  lanes[offset + 2] = c;
  lanes[offset + 3] = d;
  lanes[offset + 4] = tx;
  lanes[offset + 5] = ty;
}

/**
 * A run of rectangles belongs to one item. A partial write can give its records different worlds.
 * @perFrame
 */
export function writeBatchWorld(
  geometry: THREE.BufferGeometry,
  index: number | 'all',
  transform: Transform2DColumns
): void {
  const records = batchRecordsOf(geometry);
  const { floats } = records;
  const lanes = floats.array as Float32Array;
  let first = index === 'all' ? 0 : index;
  const end = index === 'all' ? floats.count : index + 1;
  // A full write proves all worlds equal until another writer changes the buffer version.
  const check = index === 'all' && records.sameWorldAt === floats.version && end > 0 ? 1 : end;
  while (first < check && holdsWorld(lanes, first * floats.stride + WORLD, transform)) first++;
  if (first < check) {
    for (let row = first; row < end; row++) writeWorld(lanes, row * floats.stride + WORLD, transform);
    floats.needsUpdate = true;
  }
  if (index === 'all') records.sameWorldAt = floats.version;
}

function holdsWorld(lanes: Float32Array, offset: number, { a, b, c, d, tx, ty }: Transform2DColumns) {
  return (
    lanes[offset] === Math.fround(a) &&
    lanes[offset + 1] === Math.fround(b) &&
    lanes[offset + 2] === Math.fround(c) &&
    lanes[offset + 3] === Math.fround(d) &&
    lanes[offset + 4] === Math.fround(tx) &&
    lanes[offset + 5] === Math.fround(ty)
  );
}

/** A command borrows its geometry's staging record only for the synchronous batch write. */
const stagingRecord = perObject((_geometry: THREE.BufferGeometry) => new WritableRecord());

/**
 * Writes a batch's first `count` records through one record of `item` that `write` fills, then uploads.
 * @perFrame
 */
export function writeBatchRecords<A>(
  geometry: THREE.BufferGeometry,
  item: CanvasItemDraw,
  count: number,
  write: (record: InstanceRecord, index: number, arg: A) => void,
  arg?: A
): void {
  const { floats, words } = batchRecordsOf(geometry);
  const floatLanes = floats.stride;
  const wordLanes = RECORD_LANES - floatLanes;
  const record = stagingRecord(geometry);
  record.words.fill(0);
  record.setItem(item);
  const floatArray = floats.array as Float32Array;
  const wordArray = words.array as Uint32Array;
  // Lane by lane, not through `subarray` views: this runs for each changed item each frame.
  for (let index = 0; index < count; index++) {
    write(record, index, arg as A);
    for (let lane = 0; lane < floatLanes; lane++)
      floatArray[index * floatLanes + lane] = record.floats[lane]!;
    for (let lane = 0; lane < wordLanes; lane++)
      wordArray[index * wordLanes + lane] = record.words[floatLanes + lane]!;
  }
  floats.needsUpdate = true;
  words.needsUpdate = true;
}

/** Writes `record` as record `index`: its first `floatLanes` lanes into `floats`, the rest into `words`. */
function writeRecordInto(
  { floats, words }: { floats: Float32Array; words: Uint32Array },
  floatLanes: number,
  index: number,
  record: ArrayBuffer
): void {
  floats.set(new Float32Array(record, 0, floatLanes), index * floatLanes);
  words.set(new Uint32Array(record, floatLanes * 4), index * (RECORD_LANES - floatLanes));
}

/**
 * `color * base_color`, turned linear for a linear render target (`renderer_canvas_render_rd.cpp:2425`).
 * @perFrame
 */
export function modulated(color: Rgba, item: CanvasItemDraw): Rgba {
  return modulatedInto({ r: 0, g: 0, b: 0, a: 0 }, color, item);
}

/**
 * Writes the colour of the current command into storage owned by the batch.
 * @perFrame
 */
export function modulatedInto(out: Rgba, color: Rgba, item: CanvasItemDraw): Rgba {
  multiplyColorInto(out, color, item.finalModulate);
  return item.usesLinearColors ? srgbToLinearColorInto(out, out) : out;
}

/** The vertex attributes of a record, eight vec4 in a row: `attrib_A` to `attrib_H`. */
const ATTRIBUTES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((letter) => `attrib_${letter}`);
const RECORD_LANES = CANVAS_INSTANCE_DATA_BYTES / 4;

/** The float and the word lanes of a batch's records, two buffers that three uploads apart. */
export interface BatchRecords {
  readonly floats: THREE.InterleavedBuffer;
  readonly words: THREE.InterleavedBuffer;
  sameWorldAt?: number;
}

/** A batch geometry keeps its buffers for its life, so its records build once. */
export const batchRecordsOf = perObject((geometry: THREE.BufferGeometry): BatchRecords => {
  const bufferOf = (name: string) => (geometry.getAttribute(name) as THREE.InterleavedBufferAttribute).data;
  return { floats: bufferOf(ATTRIBUTES[0]!), words: bufferOf(ATTRIBUTES[ATTRIBUTES.length - 1]!) };
});

/**
 * The first `floatAttributes` read floats and the rest `R32G32B32A32_UINT`, as the vertex format says.
 * @canonical The instanced geometry of a canvas batch of instance records
 * @notPerFrame a batch builds its geometry once, when its layout changes
 */
export function instanceBatchGeometry(
  records: readonly ArrayBuffer[],
  floatAttributes: number,
  indices: readonly number[]
): THREE.InstancedBufferGeometry {
  const geometry = zeroBatchGeometry(records.length, floatAttributes, indices);
  const { floats, words } = batchRecordsOf(geometry);
  const lanes = { floats: floats.array as Float32Array, words: words.array as Uint32Array };
  records.forEach((record, index) => writeRecordInto(lanes, floatAttributes * 4, index, record));
  return geometry;
}

/** A batch of `count` zero records in the layout of `like`'s. */
export function batchGeometryLike(like: THREE.BufferGeometry, count: number): THREE.InstancedBufferGeometry {
  const floatAttributes = batchRecordsOf(like).floats.stride / 4;
  return zeroBatchGeometry(count, floatAttributes, Array.from(like.index!.array));
}

/** Allocates empty storage for a batch whose writer supplies its records after the layout is known. */
export function zeroBatchGeometry(
  count: number,
  floatAttributes: number,
  indices: readonly number[]
): THREE.InstancedBufferGeometry {
  const floatLanes = floatAttributes * 4;
  const wordLanes = RECORD_LANES - floatLanes;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([...indices]);
  // Two buffers, as three uploads one GL buffer for each interleaved buffer: each byte goes up once.
  setAttributes(
    geometry,
    ATTRIBUTES.slice(0, floatAttributes),
    new Float32Array(floatLanes * count),
    floatLanes
  );
  setAttributes(geometry, ATTRIBUTES.slice(floatAttributes), new Uint32Array(wordLanes * count), wordLanes);
  geometry.instanceCount = count;
  // The template places each vertex from its record, and the geometry has no `position` to bound.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return geometry;
}

/** One vec4 attribute of `names` for each four lanes of an instance's `lanes`. */
function setAttributes(
  geometry: THREE.BufferGeometry,
  names: readonly string[],
  array: Float32Array | Uint32Array,
  lanes: number
) {
  const buffer = new THREE.InstancedInterleavedBuffer(array, lanes);
  names.forEach((name, index) =>
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, index * 4))
  );
}
