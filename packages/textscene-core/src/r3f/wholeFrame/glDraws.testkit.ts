import type * as THREE from 'three';
import { INSTANCE_DATA_BYTES } from '../../godot/rendering/surfaceRepeats';
import { INSTANCES_PER_DRAW } from '../../shaders/spatial/instanceData';

/** One draw call, its state and its uniform blocks. The stand-in context lists no uniform, no sampler. */
export interface GlDraw {
  /** The node whose surface three draws. */
  readonly node: string;
  readonly call: readonly unknown[];
  readonly state: Readonly<Record<string, unknown>>;
  /** A digest of the words in each uniform block the program reads, by the block's name. */
  readonly blocks: Readonly<Record<string, number>>;
}

type Context = Record<string, (...args: unknown[]) => unknown>;

const DRAWS = ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced'];

/** Each replaces the value its last call set, and a draw reads it while its capability is on. */
const SETTERS: Readonly<Record<string, keyof WebGL2RenderingContext | null>> = {
  bindFramebuffer: null,
  bindVertexArray: null,
  colorMask: null,
  depthFunc: 'DEPTH_TEST',
  depthMask: 'DEPTH_TEST',
  frontFace: null,
  polygonModeWEBGL: null,
  useProgram: null,
  viewport: null,
  blendColor: 'BLEND',
  blendEquationSeparate: 'BLEND',
  blendFuncSeparate: 'BLEND',
  cullFace: 'CULL_FACE',
  polygonOffset: 'POLYGON_OFFSET_FILL',
  scissor: 'SCISSOR_TEST',
  stencilFunc: 'STENCIL_TEST',
  stencilMask: 'STENCIL_TEST',
  stencilOp: 'STENCIL_TEST',
};

/** Setters that write the state of another one. */
const SAME_STATE: Readonly<Record<string, string>> = {
  blendEquation: 'blendEquationSeparate',
  blendFunc: 'blendFuncSeparate',
};

/** Follows a context from its creation, as a buffer's words are known only from its uploads. */
export class GlRecorder {
  #draws: GlDraw[] = [];
  #node = '';
  #program: object | null = null;
  readonly #values = new Map<string, unknown>();
  readonly #enabled = new Set<unknown>();
  readonly #blocks: UniformBlocks;
  readonly #handles = new Map<unknown, string>();

  constructor(private readonly context: WebGL2RenderingContext) {
    const calls = context as unknown as Context;
    this.#blocks = new UniformBlocks(calls, context.UNIFORM_BUFFER);
    for (const name of [...Object.keys(SETTERS), ...Object.keys(SAME_STATE)]) {
      watch(calls, name, (...args) =>
        this.#values.set(
          SAME_STATE[name] ?? name,
          args.map((arg) => this.#readable(arg))
        )
      );
    }
    watch(calls, 'useProgram', (program) => (this.#program = program as object | null));
    watch(calls, 'enable', (capability) => this.#enabled.add(capability));
    watch(calls, 'disable', (capability) => this.#enabled.delete(capability));
    for (const name of DRAWS) watch(calls, name, (...args) => this.#note([name, ...args]));
  }

  /** Reads each draw's node from the object `renderer` draws. */
  nameDrawsOf(renderer: THREE.WebGLRenderer): void {
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      const outer = this.#node;
      this.#node = object.name || object.parent?.name || object.type;
      draw.call(renderer, camera, scene, geometry, material, object, group);
      this.#node = outer;
    };
  }

  /** The draws `frame` makes, without those of a `drawsOf` inside it. */
  drawsOf(frame: () => void): GlDraw[] {
    const outer = this.#draws;
    this.#draws = [];
    frame();
    const draws = this.#draws;
    this.#draws = outer;
    return draws;
  }

  #note(call: readonly unknown[]): void {
    this.#draws.push({
      node: this.#node,
      call,
      state: this.#stateRead(),
      blocks: this.#blocks.digestsOf(this.#program!, instancesOf(call)),
    });
  }

  #stateRead(): Record<string, unknown> {
    const isRead = ([, capability]: [string, keyof WebGL2RenderingContext | null]) =>
      capability === null || this.#enabled.has(this.context[capability]);
    const state = Object.entries(SETTERS)
      .filter(isRead)
      .map(([name]) => [name, this.#values.get(name)] as const);
    const coversByAlpha = this.#enabled.has(this.context.SAMPLE_ALPHA_TO_COVERAGE);
    return { ...Object.fromEntries(state), coversByAlpha };
  }

  /** A handle as the order it was first bound in: two handles of one kind print alike. */
  #readable(arg: unknown): unknown {
    if (typeof arg !== 'object' || arg === null) return arg;
    if (!this.#handles.has(arg)) this.#handles.set(arg, `handle ${this.#handles.size}`);
    return this.#handles.get(arg);
  }
}

/** How many instances a draw call of `DRAWS` draws. */
const instancesOf = ([name, ...args]: readonly unknown[]): number =>
  String(name).endsWith('Instanced') ? Number(args.at(-1)) : 1;

/** What a material that can repeat binds for each draw, however few instances it draws. */
const INSTANCE_BLOCK_BYTES = INSTANCES_PER_DRAW * INSTANCE_DATA_BYTES;

/** The words of each uniform buffer, the part of one bound at each point, and the points a program reads. */
class UniformBlocks {
  readonly #words = new WeakMap<object, Uint8Array>();
  readonly #bound = new Map<number, { buffer: object; start: number; end: number | undefined }>();
  /** The point of each block a program reads, by the block's name. */
  readonly #pointsOf = new WeakMap<object, Map<string, number>>();
  #target: object | null = null;

  constructor(calls: Context, target: number) {
    const watchUniforms = (name: string, note: (...args: never[]) => void) =>
      watch(calls, name, (bound, ...args) => bound === target && note(...(args as never[])));
    watchUniforms('bindBuffer', (buffer: object | null) => void (this.#target = buffer));
    watchUniforms('bufferData', (data: number | ArrayBufferView) => this.#allocate(data));
    watchUniforms('bufferSubData', (offset: number, data: Words, start?: number, length?: number) =>
      this.#upload(offset, data, start, length)
    );
    watchUniforms('bindBufferBase', (point: number, buffer: object) => this.#bind(point, buffer, 0));
    watchUniforms('bindBufferRange', (point: number, buffer: object, start: number, size: number) =>
      this.#bind(point, buffer, start, start + size)
    );
    // The stand-in answers no index, so a block goes by the name three asked for just before.
    let asked = '';
    watch(calls, 'getUniformBlockIndex', (_program, name) => (asked = name as string));
    watch(calls, 'uniformBlockBinding', (program, _index, point) => {
      const points = this.#pointsOf.get(program as object) ?? new Map<string, number>();
      this.#pointsOf.set(program as object, points.set(asked, point as number));
    });
  }

  /** Leaves out the instances past the last one drawn, which an earlier draw wrote and no shader reads. */
  digestsOf(program: object, instances: number): Record<string, number> {
    const digests: Record<string, number> = {};
    for (const [name, point] of this.#pointsOf.get(program) ?? []) {
      const { buffer, start, end } = this.#bound.get(point)!;
      const isInstanceBlock = end !== undefined && end - start === INSTANCE_BLOCK_BYTES;
      const drawnEnd = isInstanceBlock ? start + instances * INSTANCE_DATA_BYTES : end;
      digests[name] = digestOf(this.#words.get(buffer)!.subarray(start, drawnEnd));
    }
    return digests;
  }

  #allocate(data: number | ArrayBufferView): void {
    if (!this.#target) return;
    this.#words.set(this.#target, typeof data === 'number' ? new Uint8Array(data) : bytesOf(data).slice());
  }

  /** A length of 0 uploads the whole array (WebGL 2 `bufferSubData`). */
  #upload(offset: number, data: Words, start = 0, length = 0): void {
    const words = this.#target && this.#words.get(this.#target);
    words?.set(bytesOf(data.subarray(start, length ? start + length : undefined)), offset);
  }

  #bind(point: number, buffer: object, start: number, end?: number): void {
    this.#bound.set(point, { buffer, start, end });
  }
}

type Words = Float32Array | Uint32Array | Int32Array;

function bytesOf({ buffer, byteOffset, byteLength }: ArrayBufferView): Uint8Array {
  return new Uint8Array(buffer, byteOffset, byteLength);
}

/** FNV-1a over the words, as each member of a uniform block starts at one. */
function digestOf({ buffer, byteOffset, byteLength }: Uint8Array): number {
  const words = new Uint32Array(buffer, byteOffset, byteLength / Uint32Array.BYTES_PER_ELEMENT);
  let digest = 0x811c9dc5;
  for (let index = 0; index < words.length; index++) digest = Math.imul(digest ^ words[index]!, 0x01000193);
  return digest >>> 0;
}

function watch(calls: Context, name: string, note: (...args: unknown[]) => void): void {
  const call = calls[name]!;
  calls[name] = (...args) => {
    note(...args);
    return call.apply(calls, args);
  };
}
