import type * as THREE from 'three';
import { int } from 'three/tsl';
import { Node, NodeUpdateType, UniformArrayNode, type NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';

/** A uniform block's words, which a GL buffer holds until they change. */
export class BlockWords {
  readonly words: Uint32Array;
  readonly floats: Float32Array;
  readonly ints: Int32Array;
  /** Moves at each change: a buffer uploaded at another version uploads again. */
  version = 0;
  /** The leading words a draw reads, all of them until a `write` fills fewer. */
  filledWords: number;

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
    this.version += 1;
  }

  /** Writes `bits` at word `index`, and answers whether the word changed. */
  setWord(index: number, bits: number): boolean {
    if (this.words[index] === bits) return false;
    this.words[index] = bits;
    return true;
  }
}

/** The words of a slot: a `uvec4` of a uniform block, or a texel of a row texture. */
export const SLOT_WORDS = 4;
export const SLOT_BYTES = SLOT_WORDS * Uint32Array.BYTES_PER_ELEMENT;

/** The words a draw of a block reads, or null to leave the block's buffer as it is bound. */
export type BlockWordsOf = (frame: NodeFrame) => BlockWords | null;

/** Owns its buffers: three uploads a block each draw (r187 WebGLUniformsGroups.js:235). */
export class UniformBlockNode extends UniformArrayNode<'uvec4'> {
  override updateType = NodeUpdateType.OBJECT;
  /** Written only by the nodes handler (`nodesHandler.ts`): the node's block names in each program built. */
  readonly namesIn = new WeakMap<WebGLProgram, readonly string[]>();
  /** The draw whose binding has run: the handler updates a node again when a draw changes program. */
  private boundFrame: NodeFrame | null = null;
  private boundRenderId = Number.NaN;
  private boundProgram: WebGLProgram | null = null;
  /** Written only by `pointsIn`, at a program's first draw. */
  private readonly points = new WeakMap<WebGLProgram, readonly number[]>();

  /** The words each draw binds: none until a caller sets it. */
  wordsOf: BlockWordsOf = () => null;

  constructor(readonly slots: number) {
    super(
      Array.from({ length: slots }, () => 0),
      'uvec4'
    );
  }

  /** The slot at `index`, loaded once a scope however many lanes the stage reads. */
  slot(index: Node | number): Node {
    const at = typeof index === 'number' ? int(index) : index;
    return new SlotRead(this.element(at as never) as unknown as Node);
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
  bind(gl: WebGL2RenderingContext, context: ContextBlocks, program: WebGLProgram, frame: NodeFrame): void {
    // Each renderer has a frame of its own, whose `renderId` counts its draws apart from the others.
    if (frame === this.boundFrame && frame.renderId === this.boundRenderId && program === this.boundProgram)
      return;
    this.boundFrame = frame;
    this.boundRenderId = frame.renderId;
    this.boundProgram = program;
    const words = this.wordsOf(frame);
    const points = this.pointsIn(gl, context, program);
    if (!words || !points) return;
    if (words.slots !== this.slots)
      throw new Error(`expected ${this.slots} slots for the block, got ${words.slots}`);
    const held = uploaded(gl, context, words);
    if (frame.material) keepWhileBound(gl, context, words, held, frame.material);
    const { buffer } = held;
    for (const point of points) {
      if (context.bound[point] === buffer) continue;
      gl.bindBufferBase(gl.UNIFORM_BUFFER, point, buffer);
      context.bound[point] = buffer;
    }
  }

  /** Each of the node's binding points in `program`, or nothing before the handler names its blocks. */
  private pointsIn(gl: WebGL2RenderingContext, context: ContextBlocks, program: WebGLProgram) {
    let points = this.points.get(program);
    if (points) return points;
    const names = this.namesIn.get(program);
    if (!names) return undefined;
    points = names.map((name) => pointOf(gl, context, program, name));
    this.points.set(program, points);
    return points;
  }
}

/** Binds the blocks a draw reads, once every node of the draw has updated and written its values. */
export function bindBlocks(
  renderer: THREE.WebGLRenderer,
  frame: NodeFrame,
  blocks: readonly UniformBlockNode[]
): void {
  const program = currentProgram(renderer, frame.material);
  if (!program) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const context = contextBlocksOf(gl);
  for (const block of blocks) block.bind(gl, context, program, frame);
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

/** The program three draws `material` with, or nothing before its first build. */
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
  /** The buffer bound at each point, by point. */
  readonly bound: (WebGLBuffer | undefined)[];
}

/** How often the context of `gl` was restored: a restore keeps `gl` and drops every buffer it held. */
const restoresOf = perObject((gl: WebGL2RenderingContext) => {
  const restores = { count: 0 };
  gl.canvas.addEventListener('webglcontextrestored', () => (restores.count += 1));
  return restores;
});

const contextBlocksOf = perObject(
  (gl: WebGL2RenderingContext): ContextBlocks => ({
    topPoint: (gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number) - 1,
    buffers: new WeakMap(),
    bound: [],
  }),
  { stamp: (gl) => restoresOf(gl).count }
);

/** Each block name of a program at its binding point, given at its first draw. */
const pointsOf = perObject((_program: WebGLProgram) => new Map<string, number>());

/** A block's buffer on one context, and the materials whose draws bind it. */
interface HeldBuffer {
  readonly buffer: WebGLBuffer;
  version: number;
  readonly materials: Set<THREE.Material>;
}

/** The buffer of `words` on `gl`, its filled words uploaded again when their version moved. */
function uploaded(gl: WebGL2RenderingContext, blocks: ContextBlocks, words: BlockWords): HeldBuffer {
  let held = blocks.buffers.get(words);
  if (!held) {
    held = { buffer: allocated(gl, words.words.byteLength), version: Number.NaN, materials: new Set() };
    blocks.buffers.set(words, held);
  }
  if (held.version === words.version) return held;
  // A length of 0 would upload the whole array (WebGL 2 `bufferSubData`), and no draw reads an empty fill.
  if (words.filledWords > 0) {
    gl.bindBuffer(gl.UNIFORM_BUFFER, held.buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, words.words, 0, words.filledWords);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }
  held.version = words.version;
  return held;
}

/** Deletes the buffer when the last material that binds it is disposed: one block may serve many. */
function keepWhileBound(
  gl: WebGL2RenderingContext,
  blocks: ContextBlocks,
  words: BlockWords,
  held: HeldBuffer,
  material: THREE.Material
): void {
  if (held.materials.has(material)) return;
  held.materials.add(material);
  const release = () => {
    material.removeEventListener('dispose', release);
    held.materials.delete(material);
    // A restored context made another buffer: the held one went with the lost context.
    if (held.materials.size > 0 || blocks.buffers.get(words) !== held) return;
    gl.deleteBuffer(held.buffer);
    blocks.buffers.delete(words);
    blocks.bound.forEach((buffer, point) => {
      if (buffer === held.buffer) blocks.bound[point] = undefined;
    });
  };
  material.addEventListener('dispose', release);
}

/** A uniform buffer of `bytes`, allocated once so an upload never reallocates the store a draw may read. */
function allocated(gl: WebGL2RenderingContext, bytes: number): WebGLBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, bytes, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  return buffer;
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
