import { truncate } from '@textscene/utils/truncate';
import type { DrawScope } from '../pipeline/drawScope.js';
import { scenePassesOf } from '../pipeline/scenePass.js';
import { StatePerRender } from '../pipeline/statePerRender.js';
import type { TemplateBlock } from '../template/templateBlock.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import { backBufferHintsOf } from '../uniforms/backBuffer.js';
import type { PassTextures } from '../uniforms/passTextures.js';
import type { BlockWordsOf } from '../uniforms/uniformBlock.js';
import { visitLightmapTextures } from './lightmaps.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

interface Uniform {
  value: unknown;
}

/** A pass owns its blocks. The material still owns its plain uniforms, texture nodes and readers. */
class SavedInputs {
  private readonly nodes: Uniform[] = [];
  private readonly values: unknown[] = [];
  private readonly arrays: unknown[][] = [];
  private readonly lengths: number[] = [];
  private readonly contents: unknown[] = [];
  private readonly blocks: TemplateBlock[] = [];
  private readonly readers: BlockWordsOf[] = [];

  /** @perFrame */
  save(spatial: TranspiledSpatial, textures: PassTextures): void {
    spatial.uniforms.forEach(this.saveUniform);
    spatial.blocks.forEach(this.saveBlock);
    textures.forEach(this.saveNode);
    visitLightmapTextures(spatial.textures, this.saveNode);
  }

  /** @perFrame */
  private readonly saveNode = (node: Uniform): void => {
    this.nodes.push(node);
    this.values.push(node.value);
  };

  /** @perFrame */
  private readonly saveUniform = (uniform: TemplateUniform): void => {
    if ('isUniformNode' in uniform && 'value' in uniform) this.saveNode(uniform);
  };

  /** @perFrame */
  private readonly saveBlock = (block: TemplateBlock): void => {
    this.blocks.push(block);
    this.readers.push(block.node.wordsOf);
    // The empty prefix identifies a plain array, such as the light indices.
    if (!block.prefix) block.writers.forEach(this.saveArray);
  };

  /** @perFrame */
  private readonly saveArray = (writer: TemplateUniform): void => {
    if (!('array' in writer)) return;
    const array = writer.array;
    this.arrays.push(array);
    this.lengths.push(array.length);
    for (let i = 0; i < array.length; i++) this.contents.push(array[i]);
  };

  /** @perFrame */
  restore(): void {
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i]!.value = this.values[i];
    for (let i = 0; i < this.blocks.length; i++) this.blocks[i]!.node.wordsOf = this.readers[i]!;
    let at = 0;
    for (let i = 0; i < this.arrays.length; i++) {
      const array = this.arrays[i]!;
      const length = this.lengths[i]!;
      truncate(array, length);
      for (let j = 0; j < length; j++) array[j] = this.contents[at++];
    }
    truncate(this.nodes, 0);
    truncate(this.values, 0);
    truncate(this.arrays, 0);
    truncate(this.lengths, 0);
    truncate(this.contents, 0);
    truncate(this.blocks, 0);
    truncate(this.readers, 0);
  }
}

interface DrawInputs {
  readonly textures: PassTextures;
  current: object | null;
}

/** @notPerFrame once for a program that draws another view of itself from a hook or reader */
function interruptedDraw(spatial: TranspiledSpatial, draws: StatePerRender<DrawInputs>): DrawScope {
  const inputs = new StatePerRender(() => new SavedInputs());
  const buffers = backBufferHintsOf(spatial.parameters);
  return {
    /** @perFrame */
    leaveDraw() {
      inputs.enter();
      inputs.now().save(spatial, draws.now().textures);
      for (let i = 0; i < buffers.length; i++) buffers[i]!.leaveDraw();
      draws.enter();
    },
    /** @perFrame */
    returnToDraw() {
      const inner = draws.now();
      inner.textures.clear();
      inner.current = null;
      draws.leave();
      try {
        // An unfinished bind continues at its next sampler. Do not enter its live getter again.
        if (draws.now().current) spatial.drawHooks.refreshBlocks(true);
      } finally {
        for (let i = 0; i < buffers.length; i++) buffers[i]!.returnToDraw();
        inputs.now().restore();
        inputs.leave();
      }
    },
  };
}

/** @notPerFrame once for a material */
export function restoreAfterNestedDraw(spatial: TranspiledSpatial, draws: StatePerRender<DrawInputs>): void {
  for (const buffer of backBufferHintsOf(spatial.parameters)) buffer.readEachRender(spatial.drawHooks);
  let draw: DrawScope | undefined;
  /** @perFrame */
  spatial.drawHooks.beforeNested = (frame) => {
    const list = scenePassesOf(frame).current();
    list?.interrupt((draw ??= interruptedDraw(spatial, draws)));
  };
}
