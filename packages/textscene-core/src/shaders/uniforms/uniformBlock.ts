import type * as THREE from 'three';
import { add, div, int, mod, mul } from 'three/tsl';
import { intNode, tsl } from '../language/compositeParts.js';
import { Node, NodeUpdateType, UniformArrayNode, type NodeBuilder, type NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { deletionOf, restoresOf } from '../contextRestores.js';
import { roundUp } from '../template/blockLayout.js';
import { sameWordsAt } from '../template/sameWordsAt.js';
import { allocated, LEAST_UNIFORM_BLOCK_BYTES } from './uniformBuffer.js';
import { BlockArena, type WordsPlace } from './blockArena.js';

/** A uniform block's words, which a GL buffer holds until they change. */
export class BlockWords {
  readonly words: Uint32Array;
  readonly floats: Float32Array;
  readonly ints: Int32Array;
  /** Moves at each change: a buffer uploaded at another version uploads again. */
  version = 0;
  /** The leading words a draw reads, all of them until a `write` fills fewer. */
  filledWords: number;
  /** Only a buffer holding this exact version can keep the words outside [first, end). */
  readonly changes = { fromVersion: -1, first: 0, end: 0 };

  constructor(readonly slots: number) {
    this.words = new Uint32Array(slots * SLOT_WORDS);
    this.filledWords = this.words.length;
    this.floats = new Float32Array(this.words.buffer);
    this.ints = new Int32Array(this.words.buffer);
  }

  /** Writes `words` from the first slot: a draw reads none past them (rasterizer_canvas_gles3.cpp:296). */
  write(words: Uint32Array): void {
    if (words.length > this.words.length)
      throw new Error(`expected at most ${this.words.length} words in the block, got ${words.length}`);
    this.words.set(words);
    this.filledWords = words.length;
    this.changes.fromVersion = -1;
    this.version += 1;
  }

  /** Marks the first `filledWords` words as rewritten in place: a draw uploads all of them. */
  refill(filledWords: number): void {
    this.filledWords = filledWords;
    this.changes.fromVersion = -1;
    this.version += 1;
  }

  /** Writes `bits` at word `index`, and answers whether the word changed. */
  setWord(index: number, bits: number): boolean {
    if (this.words[index] === bits) return false;
    this.words[index] = bits;
    this.markChanged(index, index + 1);
    return true;
  }

  /** A packer records each changed range before advancing the version once for the whole update. */
  markChanged(first: number, end: number): void {
    const changes = this.changes;
    if (changes.fromVersion !== this.version) {
      changes.fromVersion = this.version;
      changes.first = first;
      changes.end = end;
    } else {
      if (first < changes.first) changes.first = first;
      if (end > changes.end) changes.end = end;
    }
  }

  /** An unchanged pack keeps the previous range available to another context. */
  commitChanges(): void {
    if (this.changes.fromVersion === this.version) this.version++;
  }
}

/** An array index: a constant, or an integer node of the stage. */
export type Element = Node | number;

/** The element of an array of whole slots that a read starts from: its first slot is `index * slots`. */
export interface BlockRow {
  readonly index: Node;
  readonly slots: number;
}

/** The slot `index` past the start of `row`, counted from the block's first slot. */
export function flatSlot(index: Element, row?: BlockRow): Element {
  if (!row) return index;
  const rowStart = tsl(mul)(row.index, intNode(row.slots));
  if (index === 0) return rowStart;
  return tsl(add)(rowStart, typeof index === 'number' ? intNode(index) : index);
}

/** The words of a slot: a `uvec4` of a uniform block, or a texel of a row texture. */
export const SLOT_WORDS = 4;
export const SLOT_BYTES = SLOT_WORDS * Uint32Array.BYTES_PER_ELEMENT;

/** The words a draw of a block reads, or null to leave the block's buffer as it is bound. */
export type BlockWordsOf = (frame: NodeFrame) => BlockWords | null;

/** Owns its buffers: three uploads a block each draw (r187 WebGLUniformsGroups.js:235). */
export class UniformBlockNode extends UniformArrayNode<'uvec4'> {
  // eslint-disable-next-line no-restricted-syntax -- each draw binds the block of its own object
  override updateType = NodeUpdateType.OBJECT;
  /** Written only by the nodes handler (`nodesHandler.ts`): the node's block names in each program built. */
  readonly namesIn = new WeakMap<WebGLProgram, readonly string[]>();
  /** The draw whose binding has run: the handler updates a node again when a draw changes program. */
  private boundFrame: NodeFrame | null = null;
  private boundRenderId = Number.NaN;
  private boundProgram: WebGLProgram | null = null;
  /** Written only by `pointsIn`, at a program's first draw. */
  private readonly points = new WeakMap<WebGLProgram, readonly number[]>();

  /** Written only by the block's owner: true where a draw fills a runtime-sized array in part. */
  takesShortWords = false;

  /** The words each draw binds: none until a caller sets it. */
  wordsOf: BlockWordsOf = () => null;
  /** An already uploaded range reserved for the material drawing now. */
  prepared: UniformRanges | null = null;

  // Rows as structs: ANGLE clamps each dynamic index, so two per read double the lit cost on lavapipe.
  constructor(
    readonly slots: number,
    readonly rowSlots = 1
  ) {
    super(
      Array.from({ length: slots }, () => 0),
      'uvec4'
    );
  }

  /** The slot at `index` past `row`, loaded once a scope however many lanes the stage reads. */
  slot(index: Element, row?: BlockRow): Node {
    if (this.rowSlots === 1) {
      const flat = flatSlot(index, row);
      return new SlotRead(
        this.element((typeof flat === 'number' ? int(flat) : flat) as never) as unknown as Node
      );
    }
    return new SlotRead(this.rowSlot(index, row));
  }

  /** `index` past `row` as its row and its slot in the row: constants where the reader's are. */
  private rowSlot(index: Element, row: BlockRow | undefined): Node {
    if (row?.slots === this.rowSlots && typeof index === 'number') {
      const rowsPast = Math.floor(index / this.rowSlots);
      const rowIndex = rowsPast === 0 ? row.index : tsl(add)(row.index, intNode(rowsPast));
      return new RowSlotNode(this, rowIndex, intNode(index % this.rowSlots));
    }
    const flat = flatSlot(index, row);
    if (typeof flat === 'number')
      return new RowSlotNode(this, intNode(Math.floor(flat / this.rowSlots)), intNode(flat % this.rowSlots));
    const rowSlots = intNode(this.rowSlots);
    return new RowSlotNode(this, tsl(div)(flat, rowSlots), tsl(mod)(flat, rowSlots));
  }

  override setup(builder: NodeBuilder): null {
    const setUp = super.setup(builder) as null;
    if (this.rowSlots > 1) {
      declareRow(builder, this.rowSlots);
      this.bufferType = rowTypeName(this.rowSlots);
      this.bufferCount = this.slots / this.rowSlots;
    }
    return setUp;
  }

  // The node's buffers hold the words: three's copy of `value` is never uploaded.
  override updateBuffer(): void {}

  /** Runs at the node's update, before the handler binds the block (`nodesHandler.ts`). */
  beforeDraw: (frame: NodeFrame) => void = () => {};

  override update(frame: NodeFrame): undefined {
    this.beforeDraw(frame);
    return undefined;
  }

  /** Binds this draw's words to the program's blocks, uploading them when they changed. */
  bindToProgram(
    gl: WebGL2RenderingContext,
    context: ContextBlocks,
    program: WebGLProgram,
    frame: NodeFrame
  ): void {
    // Each renderer has a frame of its own, whose `renderId` counts its draws apart from the others.
    if (frame === this.boundFrame && frame.renderId === this.boundRenderId && program === this.boundProgram)
      return;
    this.boundFrame = frame;
    this.boundRenderId = frame.renderId;
    this.boundProgram = program;
    const points = this.pointsIn(gl, context, program);
    if (this.prepared && frame.material === this.prepared.material) {
      if (points) for (let i = 0; i < points.length; i++) this.prepared.bindPoint(points[i]!);
      return;
    }
    const words = this.wordsOf(frame);
    if (!words || !points) return;
    if (words.slots > this.slots)
      throw new Error(`expected at most ${this.slots} slots for the block, got ${words.slots}`);
    if (words.slots < this.slots && !this.takesShortWords)
      throw new Error(`expected ${this.slots} slots for the block, got ${words.slots}`);
    const blockBytes = this.slots * SLOT_BYTES;
    const held = uploaded(gl, context, words, blockBytes);
    if (held.blockBytes !== blockBytes)
      throw new Error(
        `expected the ${held.blockBytes} byte block that holds the words, got one of ${blockBytes} bytes`
      );
    if (frame.material) keepWhileBound(context, words, held, frame.material);
    const { buffer, at } = held;
    for (let index = 0; index < points.length; index++) {
      const point = points[index]!;
      if (context.bound[point] === buffer && context.boundAt[point] === at) continue;
      if (words.slots < this.slots) gl.bindBufferRange(gl.UNIFORM_BUFFER, point, buffer, at, blockBytes);
      else gl.bindBufferBase(gl.UNIFORM_BUFFER, point, buffer);
      context.bound[point] = buffer;
      context.boundAt[point] = at;
    }
  }

  /** Each of the node's binding points in `program`, or nothing before the handler names its blocks. */
  private pointsIn(gl: WebGL2RenderingContext, context: ContextBlocks, program: WebGLProgram) {
    let points = this.points.get(program);
    if (points) return points;
    const names = this.namesIn.get(program);
    if (!names) return undefined;
    points = bindingPointsOf(gl, context, program, names);
    this.points.set(program, points);
    return points;
  }
}

// Apart from `pointsIn`: a closure over its parameters builds their context on each call, cached or not.
function bindingPointsOf(
  gl: WebGL2RenderingContext,
  context: ContextBlocks,
  program: WebGLProgram,
  names: readonly string[]
): number[] {
  return names.map((name) => pointOf(gl, context, program, name));
}

/**
 * Binds the blocks a draw reads, once every node of the draw has updated and written its values.
 * @perFrame
 */
export function bindBlocks(
  renderer: THREE.WebGLRenderer,
  frame: NodeFrame,
  blocks: readonly UniformBlockNode[]
): void {
  const program = currentProgram(renderer, frame.material);
  if (!program) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const context = contextBlocksOf(gl);
  for (let index = 0; index < blocks.length; index++)
    blocks[index]!.bindToProgram(gl, context, program, frame);
}

const rowTypeName = (slots: number) => `BlockRow${slots}`;

/** One key a row size, so a stage declares each row struct once whatever blocks share it. */
const rowKeys = new Map<number, object>();

/** Declares the struct of `slots` slots in each stage: three prints it before the blocks. */
function declareRow(builder: NodeBuilder, slots: number): void {
  let key = rowKeys.get(slots);
  if (!key) rowKeys.set(slots, (key = {}));
  const structs = builder as unknown as {
    getStructTypeFromNode(node: object, members: readonly RowMember[], name: string, stage: string): unknown;
  };
  // three prints a member as `type name;`, so the name carries the array size.
  const members = [{ name: `s[${slots}]`, type: 'uvec4' }];
  for (const stage of ['vertex', 'fragment'])
    structs.getStructTypeFromNode(key, members, rowTypeName(slots), stage);
}

interface RowMember {
  readonly name: string;
  readonly type: string;
}

/** Slot `slot` of row `row` of a block of rows: `block[row].s[slot]`. */
class RowSlotNode extends Node {
  constructor(
    private readonly block: UniformBlockNode,
    private readonly row: Node,
    private readonly slotInRow: Node
  ) {
    super('uvec4');
  }

  override getScope(): this {
    return this.block.getScope() as unknown as this;
  }

  override isCacheable(): boolean {
    return false;
  }

  override generate(builder: NodeBuilder): string {
    const block = this.block.build(builder);
    const row = this.row.build(builder, 'int');
    const slot = this.slotInRow.build(builder, 'int');
    return `${block}[ ${row} ].s[ ${slot} ]`;
  }
}

/** A slot node its reads share, which three loads into a constant once a scope, as it holds a texel. */
class SlotRead extends Node {
  // Not `element`: the field would hide the `element` method a dynamic index of the slot calls.
  constructor(private readonly loaded: Node) {
    super('uvec4');
  }

  // Not a variable: one made at setup sits where setup runs, before the loop that changes its index.
  override setup(): Node {
    return this.loaded;
  }
}

/**
 * The program three draws `material` with, or nothing before its first build.
 * @perFrame
 */
function currentProgram(renderer: THREE.WebGLRenderer, material: THREE.Material | null): WebGLProgram | null {
  if (!material || !renderer.properties.has(material)) return null;
  const properties = renderer.properties.get(material) as { currentProgram?: { program: WebGLProgram } };
  return properties.currentProgram?.program ?? null;
}

/** One context's buffers, and the buffer it last bound at each binding point. */
export interface ContextBlocks {
  /** Above every point three binds: three binds a block at its own index (r187 `WebGLState.js:1185`). */
  readonly topPoint: number;
  readonly buffers: WeakMap<BlockWords, HeldBuffer>;
  /** The buffer bound at each point, by point, and the byte its range starts at. */
  readonly bound: (WebGLBuffer | undefined)[];
  readonly boundAt: number[];
  /** Holds every block's words that fill fewer slots than the block, made at the first. */
  arena: BlockArena | null;
  /** Frees the buffer of words collected while a material that binds them lives on. */
  readonly collected: FinalizationRegistry<HeldBuffer>;
}

const contextBlocksOf = perObject(
  (gl: WebGL2RenderingContext): ContextBlocks => {
    const blocks: ContextBlocks = {
      topPoint: (gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number) - 1,
      buffers: new WeakMap(),
      bound: [],
      boundAt: [],
      arena: null,
      collected: new FinalizationRegistry((held) => {
        forgetReleases(held);
        free(blocks, held);
      }),
    };
    return blocks;
  },
  /** @perFrame */
  { stamp: (gl) => restoresOf(gl).count }
);

/** Each block name of a program at its binding point, given at its first draw. */
const pointsOf = perObject((_program: WebGLProgram) => new Map<string, number>());

/** A block's words on one context: their buffer or an arena range, and each binding material's release. */
interface HeldBuffer extends WordsPlace {
  /** The size of the one block that binds the words: their place may have no room for a larger one. */
  readonly blockBytes: number;
  version: number;
  /** Weak: `collected` holds this record while the words live, and a material can reach its words. */
  readonly materials: Set<WeakRef<THREE.Material>>;
  readonly releases: WeakMap<THREE.Material, () => void>;
}

/**
 * The buffer of `words` on `gl`, its filled words uploaded again when their version moved.
 * @perFrame
 */
function uploaded(
  gl: WebGL2RenderingContext,
  blocks: ContextBlocks,
  words: BlockWords,
  blockBytes: number
): HeldBuffer {
  const held = blocks.buffers.get(words) ?? hold(gl, blocks, words, blockBytes);
  if (held.version === words.version) return held;
  // A length of 0 would upload the whole array (WebGL 2 `bufferSubData`), and no draw reads an empty fill.
  if (words.filledWords > 0) {
    const { fromVersion, first, end } = words.changes;
    const partial =
      held.version === fromVersion &&
      held.version + 1 === words.version &&
      first >= 0 &&
      first < end &&
      end <= words.filledWords;
    const start = partial ? first : 0;
    const length = partial ? end - first : words.filledWords;
    upload(gl, held, words.words, start, length);
  }
  held.version = words.version;
  return held;
}

/** @perFrame */
function upload(
  gl: WebGL2RenderingContext,
  held: HeldBuffer,
  words: Uint32Array,
  start: number,
  length: number
) {
  const at = held.at + start * Uint32Array.BYTES_PER_ELEMENT;
  gl.bindBuffer(gl.UNIFORM_BUFFER, held.buffer);
  gl.bufferSubData(gl.UNIFORM_BUFFER, at, words, start, length);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
}

/**
 * Words that fill the block get a buffer of their own; fewer take a range of the arena.
 * @notPerFrame a block's words take their buffer once on each context
 */
function hold(gl: WebGL2RenderingContext, blocks: ContextBlocks, words: BlockWords, blockBytes: number) {
  const bytes = words.words.byteLength;
  const place =
    bytes < blockBytes
      ? (blocks.arena ??= new BlockArena(gl)).place(bytes, blockBytes)
      : ownBuffer(gl, bytes);
  const held: HeldBuffer = {
    ...place,
    blockBytes,
    version: Number.NaN,
    materials: new Set(),
    releases: new WeakMap(),
  };
  blocks.buffers.set(words, held);
  blocks.collected.register(words, held, held);
  return held;
}

/** @notPerFrame a block's words take their buffer once */
function ownBuffer(gl: WebGL2RenderingContext, bytes: number): WordsPlace {
  const buffer = allocated(gl, bytes);
  return { buffer, at: 0, remove: deletionOf(gl, 'deleteBuffer', buffer) };
}

/**
 * Deletes the buffer when the last material that binds it is disposed: one block may serve many.
 * @perFrame
 */
function keepWhileBound(
  blocks: ContextBlocks,
  words: BlockWords,
  held: HeldBuffer,
  material: THREE.Material
): void {
  if (held.releases.has(material)) return;
  held.releases.set(material, releaseOnDispose(blocks, words, held, material));
}

/**
 * Apart from `keepWhileBound`: a closure over its parameters builds their context on each bind, kept or not.
 * @notPerFrame a material registers its release once
 */
function releaseOnDispose(
  blocks: ContextBlocks,
  words: BlockWords,
  held: HeldBuffer,
  material: THREE.Material
): () => void {
  // Weak, so a material that outlives the words leaves them to `collected`.
  const wordsRef = new WeakRef(words);
  const materialRef = new WeakRef(material);
  held.materials.add(materialRef);
  const release = () => {
    material.removeEventListener('dispose', release);
    held.releases.delete(material);
    if (!held.materials.delete(materialRef) || isBoundByAny(held)) return;
    blocks.collected.unregister(held);
    const kept = wordsRef.deref();
    if (kept) blocks.buffers.delete(kept);
    free(blocks, held);
  };
  material.addEventListener('dispose', release);
  return release;
}

/** Whether a material that lives on binds the words: one dropped without a dispose binds nothing. */
function isBoundByAny({ materials }: HeldBuffer): boolean {
  for (const material of materials) if (material.deref()) return true;
  return false;
}

/** @notPerFrame a collected buffer forgets its materials once */
function forgetReleases({ materials, releases }: HeldBuffer): void {
  for (const materialRef of materials) {
    const material = materialRef.deref();
    const release = material && releases.get(material);
    if (release) material.removeEventListener('dispose', release);
  }
  materials.clear();
}

/** @notPerFrame a buffer is freed once */
function free(blocks: ContextBlocks, held: HeldBuffer): void {
  held.remove();
  blocks.bound.forEach((bound, point) => {
    if (bound === held.buffer && blocks.boundAt[point] === held.at) blocks.bound[point] = undefined;
  });
}

/** The binding point of block `name` of `program`: from the top down, one for each block of the program. */
function pointOf(
  gl: WebGL2RenderingContext,
  blocks: ContextBlocks,
  program: WebGLProgram,
  name: string
): number {
  const points = pointsOf(program);
  let point = points.get(name);
  if (point !== undefined) return point;
  point = blocks.topPoint - points.size;
  const index = gl.getUniformBlockIndex(program, name);
  // The driver drops a block no stage reads, and a binding of no block is an error.
  if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, index, point);
  points.set(name, point);
  return point;
}

/** One upload with aligned ranges, each long enough to bind even the last draw's whole uniform block. */
export class UniformRanges {
  private gl!: WebGL2RenderingContext;
  private blocks!: ContextBlocks;
  private buffer: WebGLBuffer | null = null;
  private previous = new Uint32Array(0);
  private saved = 0;
  private storage = new BlockWords(0);
  private end = 0;
  material: THREE.Material | null = null;
  at = 0;

  constructor(private readonly alignment: number) {}

  /** The same context limit aligns the short blocks and the ranges of a shadow pass. */
  static forContext(gl: WebGL2RenderingContext): UniformRanges {
    const blocks = contextBlocksOf(gl);
    return new UniformRanges((blocks.arena ??= new BlockArena(gl)).alignment);
  }

  /** Reserves a draw's words and returns its byte offset.
   * @perFrame
   */
  reserve(bytes: number): number {
    if (bytes <= 0 || bytes > LEAST_UNIFORM_BLOCK_BYTES || bytes % SLOT_BYTES !== 0)
      throw new Error('Expected a whole number of slots that fit in one uniform block');
    const at = roundUp(this.end, this.alignment);
    this.end = at + bytes;
    const size = at + LEAST_UNIFORM_BLOCK_BYTES;
    if (size > this.storage.words.byteLength) {
      const next = new BlockWords(2 ** Math.ceil(Math.log2(size)) / SLOT_BYTES);
      next.words.set(this.storage.words);
      this.storage = next;
    }
    return at;
  }

  get words(): BlockWords {
    return this.storage;
  }

  /** @perFrame */
  changedBytes(): number {
    const count = this.end / Uint32Array.BYTES_PER_ELEMENT;
    const { words } = this.storage;
    if (
      !count ||
      (this.saved >= count &&
        this.previous.length === words.length &&
        sameWordsAt(this.previous, 0, words, count))
    )
      return 0;
    return this.end;
  }

  /** @perFrame */
  upload(gl: WebGL2RenderingContext): number {
    if (!this.end) return 0;
    this.gl = gl;
    const blocks = contextBlocksOf(gl);
    const words = this.storage;
    const bytes = this.blocks === blocks ? this.changedBytes() : this.end;
    if (!bytes) return 0;
    words.refill(bytes / Uint32Array.BYTES_PER_ELEMENT);
    this.buffer = uploaded(gl, blocks, words, words.words.byteLength).buffer;
    this.blocks = blocks;
    if (this.previous.length !== words.words.length) this.previous = new Uint32Array(words.words.length);
    this.previous.set(words.words);
    this.saved = words.filledWords;
    return bytes;
  }

  /** @perFrame */
  bindPoint(point: number): void {
    const { gl, blocks, buffer, at } = this;
    if (blocks.bound[point] === buffer && blocks.boundAt[point] === at) return;
    gl.bindBufferRange(gl.UNIFORM_BUFFER, point, buffer, at, LEAST_UNIFORM_BLOCK_BYTES);
    blocks.bound[point] = buffer!;
    blocks.boundAt[point] = at;
  }

  /** Called after three selects a classic program (r187 WebGLRenderer.js:1208).
   * @perFrame
   */
  bindNamed(renderer: THREE.WebGLRenderer, material: THREE.Material, name: string): void {
    const program = currentProgram(renderer, material);
    if (program) this.bindPoint(pointOf(this.gl, this.blocks, program, name));
  }

  /** @perFrame */
  clear(): void {
    this.end = 0;
    this.material = null;
  }
}
