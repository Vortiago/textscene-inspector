import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import type { BlockPacking } from './blockLayout.js';
import type { BlockMember } from './blockReader.js';
import { globalShaderUniformsOf } from '../uniforms/globalShaderUniforms.js';
import { FrameRowStore, RowStore } from './rowStore.js';
import { RowBlock } from './rowBlock.js';
import type { InterfaceBlockNode } from './templateTree.js';
import { UniformBufferBlock } from './uniformBufferBlock.js';

/** The instance name of every template's `GlobalShaderUniformData` buffer, which all programs share. */
const GLOBAL_UNIFORMS = 'global_shader_uniforms';

/** How the previewer holds a program's buffers apart from one shared row texture. */
export interface BuffersApart {
  /** The buffers that each take a texture of their own, one more sampler each. */
  readonly textures?: ReadonlySet<string>;
  /** The buffers read from a uniform block, by name, with the elements of their array of no size. */
  readonly uniformBlocks?: ReadonlyMap<string, number>;
  /** The buffers a frame writes once for every program, which share one texture that `FrameRows` holds. */
  readonly frame?: ReadonlySet<string>;
  /** The buffers another dispatch adds into, each member read from the one texel of its total. */
  readonly summed?: ReadonlySet<string>;
}

const NO_STRUCTS = () => undefined;

/** The stages of one program share them, so a buffer both stages declare is one region of one texture. */
export class TemplateBuffers {
  /** Written only by `block`, at a buffer's first block, by its instance name: `instances`. */
  readonly byName = new Map<string, RowBlock>();
  /** Written only by `block`, at the first block of a buffer `apart.uniformBlocks` names. */
  readonly uniformBlocksByName = new Map<string, UniformBufferBlock>();

  /** Written only by `block`, at the first buffer: one texture for every buffer, so one sampler for all. */
  private store: RowStore | undefined;
  /** Written only by `block`, at the first buffer `apart.frame` names. */
  private frameStore: RowStore | undefined;

  constructor(private readonly apart: BuffersApart = {}) {}

  isSummed(name: string): boolean {
    return this.apart.summed?.has(name) ?? false;
  }

  /** The value of a `buffer` block's instance, read from its region of the store or its uniform block. */
  block(block: InterfaceBlockNode, structOf: (type: string) => StructNode | undefined): StructValue {
    const name = block.instanceName!;
    const members = block.members.flatMap((member) => (member.kind === 'slot' ? [] : [member]));
    const elements = this.apart.uniformBlocks?.get(name);
    if (elements !== undefined) {
      let held = this.uniformBlocksByName.get(name);
      if (!held) {
        held = new UniformBufferBlock(members, packingOf(block), structOf, elements);
        this.uniformBlocksByName.set(name, held);
      }
      return held.value;
    }
    return this.rowsOf(name, members, packingOf(block), structOf).value;
  }

  /** The value of a buffer the template does not declare, as another pass's: `bone_transforms`. */
  added(name: string, members: readonly BlockMember[], packing: BlockPacking): StructValue {
    return this.rowsOf(name, members, packing, NO_STRUCTS).value;
  }

  private rowsOf(
    name: string,
    members: readonly BlockMember[],
    packing: BlockPacking,
    structOf: (type: string) => StructNode | undefined
  ): RowBlock {
    let rows = this.byName.get(name);
    if (!rows) {
      rows = new RowBlock(members, packing, structOf, this.storeOf(name));
      if (name === GLOBAL_UNIFORMS)
        rows.readEachDraw((frame) => frame.renderer && globalUniformsTexture(frame.renderer));
      this.byName.set(name, rows);
    }
    return rows;
  }

  private storeOf(name: string): RowStore {
    if (this.apart.frame?.has(name)) return (this.frameStore ??= new FrameRowStore());
    const isApart = name === GLOBAL_UNIFORMS || this.apart.textures?.has(name);
    return isApart ? new RowStore() : (this.store ??= new RowStore());
  }
}

/** A buffer block's packing: Godot names std430 or std140 on each. */
function packingOf(block: InterfaceBlockNode): BlockPacking {
  const named = block.qualifiers.layout.find((entry) => entry.name === 'std430' || entry.name === 'std140');
  if (!named) throw new Error(`expected std430 or std140 on buffer ${block.blockName}, found neither`);
  return named.name as BlockPacking;
}

// The frame's renderer proxies the WebGLRenderer (WebGLNodesHandler.js:211): the context keys the buffer.
function globalUniformsTexture(proxy: NodeFrame['renderer']): THREE.DataTexture {
  const renderer = proxy as unknown as THREE.WebGLRenderer;
  return globalShaderUniformsOf(renderer.getContext() as WebGL2RenderingContext).uploaded(renderer);
}
