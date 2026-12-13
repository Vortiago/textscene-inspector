import type * as THREE from 'three';
import { bitAnd, shiftRight } from 'three/tsl';
import type { Node, NodeFrame } from 'three/webgpu';
import { intNode, tsl } from '../language/compositeParts.js';
import type { StructValue } from '../language/emitValue.js';
import type { StructNode } from '../language/shaderTree.js';
import type { BlockPacking } from './blockLayout.js';
import { blockValue, type BlockMember } from './blockReader.js';
import { flatSlot, type Element } from '../uniforms/uniformBlock.js';
import { ROW_TEXELS, RowStore, type DrawWords, type RowRegion } from './rowStore.js';
import type { FrameChanges } from './drawnTextureBinding.js';

/** A storage buffer block as a region of a `RowStore`, read at its offsets: WebGL 2 has no buffers. */
export class RowBlock {
  /** The block's instance as the stage reads it: each member by name. */
  readonly value: StructValue;
  /** Written only by `region` and `place`, at the first read or write: an unread block takes no rows. */
  private placed: RowRegion | undefined;

  constructor(
    members: readonly BlockMember[],
    packing: BlockPacking,
    structOf: (type: string) => StructNode | undefined,
    private readonly store = new RowStore()
  ) {
    this.value = blockValue(members, packing, structOf, (index, row) => this.texel(flatSlot(index, row)));
  }

  /** The texture of the store, which every block of the program shares. */
  get texture(): THREE.DataTexture {
    return this.store.texture;
  }

  private get region(): RowRegion {
    return (this.placed ??= this.store.region());
  }

  /** Writes the block's words from the first word of its region. */
  write(words: Uint32Array): void {
    this.store.write(this.region, words);
  }

  /** Writes each drawn object's words before its draw, and leaves the last ones for a null. */
  writeEachDraw(wordsOf: DrawWords): void {
    this.store.writeEachDraw(this.region, wordsOf);
  }

  /** Points each draw at the texture `textureOf` answers, or at its own for null. */
  readEachDraw(textureOf: (frame: NodeFrame) => THREE.DataTexture | null): void {
    this.store.readEachDraw(this.region, textureOf);
  }

  /** Takes the block's region now. A store lays its regions out again for each new one. */
  place(): void {
    this.placed ??= this.store.region();
  }

  /** Reads the block from row `firstRow` of `texture`, which `FrameRows` writes once for every program. */
  readFrom(texture: THREE.DataTexture, firstRow: number, changes?: FrameChanges): void {
    this.store.readFrom(texture, this.region, firstRow, changes);
  }

  /** The texel at `index`, a constant or an `int` node, in rows of `ROW_TEXELS` texels. */
  private texel(index: Element): Node {
    if (typeof index === 'number')
      return this.fetch(intNode(index % ROW_TEXELS), intNode(Math.floor(index / ROW_TEXELS)));
    const x = tsl(bitAnd)(index, intNode(ROW_TEXELS - 1));
    const y = tsl(shiftRight)(index, intNode(Math.log2(ROW_TEXELS)));
    return this.fetch(x, y);
  }

  private fetch(x: Node, y: Node): Node {
    return this.store.fetch(this.region, x, y);
  }
}
