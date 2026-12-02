import type * as THREE from 'three';
import { Node, NodeUpdateType, UniformArrayNode, type NodeFrame } from 'three/webgpu';
import { heldInVariable } from '../language/heldInVariable.js';
import { perObject } from '../pipeline/perObject.js';

/** A uniform block's words, which a GL buffer holds until they change. */
export class BlockWords {
  readonly words: Uint32Array;
  /** Moves at each write: a buffer uploaded at another version uploads again. */
  version = 0;

  constructor(readonly slots: number) {
    this.words = new Uint32Array(slots * SLOT_WORDS);
  }

  /** Writes `words` from the first slot, and zeros past them. */
  write(words: Uint32Array): void {
    if (words.length > this.words.length)
      throw new Error(`expected at most ${this.words.length} words in the block, got ${words.length}`);
    this.words.set(words);
    this.words.fill(0, words.length);
    this.version += 1;
  }
}

/** A slot of a uniform block: one `uvec4`, 16 bytes. */
const SLOT_WORDS = 4;

/** The words a draw of a block reads, or null to leave the block's buffer as it is bound. */
export type BlockWordsOf = (frame: NodeFrame) => BlockWords | null;

/**
 * A `uvec4` array in a uniform block of its own, bound to the buffer of the words each draw reads.
 * Godot uploads its light UBO once a render (`rasterizer_canvas_gles3.cpp:293-296`). three uploads a
 * typed array's block at every draw (r187 `WebGLUniformsGroups.js:235`), so this node owns its buffers.
 */
export class UniformBlockNode extends UniformArrayNode<'uvec4'> {
  override updateType = NodeUpdateType.OBJECT;
  /** Written only by the nodes handler (`nodesHandler.ts`): the node's block names in each program built. */
  readonly namesIn = new WeakMap<WebGLProgram, readonly string[]>();
  /** The draw whose binding has run: the handler updates a node again when a draw changes program. */
  private boundFor = { renderId: Number.NaN, program: null as WebGLProgram | null };

  /** The words each draw binds: none until a caller sets it. */
  wordsOf: BlockWordsOf = () => null;

  constructor(readonly slots: number) {
    super(
      Array.from({ length: slots }, () => 0),
      'uvec4'
    );
  }

  /** The slot at `index`, loaded once a scope however many lanes the stage reads. */
  slot(index: Node): Node {
    return new SlotRead(this.element(index as never) as unknown as Node);
  }

  // The node's buffers hold the words: three's copy of `value` is never uploaded.
  override updateBuffer(): void {}

  override update(frame: NodeFrame): undefined {
    const renderer = frame.renderer as unknown as THREE.WebGLRenderer;
    const program = currentProgram(renderer, frame.material);
    if (!program) return undefined;
    if (frame.renderId === this.boundFor.renderId && program === this.boundFor.program) return undefined;
    this.boundFor = { renderId: frame.renderId, program };
    const words = this.wordsOf(frame);
    const names = this.namesIn.get(program);
    if (!words || !names) return undefined;
    if (words.slots !== this.slots)
      throw new Error(`expected ${this.slots} slots for the block, got ${words.slots}`);
    bindWords(renderer.getContext() as WebGL2RenderingContext, program, names, words);
    return undefined;
  }
}

/** An element held in a variable where it is first read, as three holds a texel (r187 `TextureNode.js:683-753`). */
class SlotRead extends Node {
  constructor(private readonly element: Node) {
    super('uvec4');
  }

  override setup(): Node {
    return heldInVariable(this.element);
  }
}

/** The program three draws `material` with, or nothing before its first build. */
function currentProgram(renderer: THREE.WebGLRenderer, material: THREE.Material | null): WebGLProgram | null {
  if (!material || !renderer.properties.has(material)) return null;
  const properties = renderer.properties.get(material) as { currentProgram?: { program: WebGLProgram } };
  return properties.currentProgram?.program ?? null;
}

/** One context's buffers, and the buffer it last bound at each binding point. */
interface ContextBlocks {
  /** Above every point three binds: three binds a block at its own index (r187 `WebGLState.js:1185`). */
  readonly topPoint: number;
  readonly buffers: WeakMap<BlockWords, { buffer: WebGLBuffer; version: number }>;
  readonly bound: Map<number, WebGLBuffer>;
}

const contextBlocksOf = perObject((gl: WebGL2RenderingContext): ContextBlocks => ({
  topPoint: (gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS) as number) - 1,
  buffers: new WeakMap(),
  bound: new Map(),
}));

/** Each block name of a program at its binding point, given at its first draw. */
const pointsOf = perObject((_program: WebGLProgram) => new Map<string, number>());

/** Uploads `words` when they changed, and binds their buffer to the program's blocks `names`. */
function bindWords(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly string[],
  words: BlockWords
): void {
  const blocks = contextBlocksOf(gl);
  const buffer = uploaded(gl, blocks, words);
  for (const name of names) {
    const point = pointOf(gl, blocks, program, name);
    if (blocks.bound.get(point) === buffer) continue;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, point, buffer);
    blocks.bound.set(point, buffer);
  }
}

function uploaded(gl: WebGL2RenderingContext, blocks: ContextBlocks, words: BlockWords): WebGLBuffer {
  let held = blocks.buffers.get(words);
  if (!held) {
    held = { buffer: gl.createBuffer(), version: Number.NaN };
    blocks.buffers.set(words, held);
  }
  if (held.version === words.version) return held.buffer;
  gl.bindBuffer(gl.UNIFORM_BUFFER, held.buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, words.words, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  held.version = words.version;
  return held.buffer;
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
