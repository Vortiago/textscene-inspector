import * as THREE from 'three';
import { add, ivec2, nodeObject, uniform } from 'three/tsl';
import { NodeUpdateType, type Node, type NodeBuilder, type NodeFrame, type UniformNode } from 'three/webgpu';
import { intNode, tsl } from '../language/compositeParts.js';
import { ShaderUvTextureNode } from '../uniforms/shaderUvTexture.js';

/** The texels of one row. WebGL 2 promises 2048 texels a side, so a row stays inside it. */
export const ROW_TEXELS = 1024;

/** A texel holds 16 bytes: four 32-bit words. */
export const TEXEL_WORDS = 4;

const ROW_WORDS = ROW_TEXELS * TEXEL_WORDS;

/** The rows of one block: its words, and its first row, which the store moves. */
export interface RowRegion {
  words: Uint32Array;
  rows: number;
  /** Written only by `move`. */
  firstRow: number;
  /** A constant for a region fixed at row 0, so no draw binds three's per-object group for it. */
  readonly firstRowNode: Node;
}

/** The words a draw of `object` writes, or null to leave the last ones. */
export type DrawWords = (object: THREE.Object3D, frame: NodeFrame) => Uint32Array | null;

/** Each fetch is a clone that keeps the class and the shared writes, and reads the store node's texture. */
class RowsNode extends ShaderUvTextureNode {
  // eslint-disable-next-line no-restricted-syntax -- each draw writes the rows of its own object
  override updateType = NodeUpdateType.OBJECT;
  /** Written only by `RowStore.writeEachDraw` and `readEachDraw`, once for each region a draw writes. */
  drawWrites: ((frame: NodeFrame) => void)[] = [];
  /** Shared by the clones: the draw whose writes have run. */
  written = { renderId: Number.NaN };

  // Rows are stored top-down, never flipped: a fetch carries no flip branch (r187 `TextureNode.js:412`).
  setupUV(_builder: NodeBuilder, uvNode: Node): Node {
    return uvNode;
  }

  // Clones update at each draw (`NodeFrame.js:294`); `renderId` counts draws (`WebGLNodesHandler.js:598`).
  override update(frame: NodeFrame): undefined {
    if (frame.renderId === this.written.renderId) return undefined;
    this.written.renderId = frame.renderId;
    for (let i = 0; i < this.drawWrites.length; i++) this.drawWrites[i]!(frame);
    return undefined;
  }

  override clone(): this {
    const node = super.clone();
    node.drawWrites = this.drawWrites;
    node.written = this.written;
    // three's clone drops the reference (r187 `TextureNode.js:1026-1038`), so each would hold a texture.
    node.referenceNode = this.referenceNode ?? this;
    return node;
  }
}

/** The storage buffer blocks of a program in one `RGBA32UI` texture: WebGL 2 guarantees 16 samplers. */
export class RowStore {
  readonly texture = rowTexture(1);
  readonly node: RowsNode;
  private readonly regions: RowRegion[] = [];
  private hasWriter = false;
  private readsOther = false;

  constructor() {
    this.node = nodeObject(new RowsNode(this.texture)) as unknown as RowsNode;
    // Keyed on the store: unwritten stores share a zero texture, and a region added mid-build swaps it.
    this.node.mergeable = false;
    this.settle();
  }

  /** A region after the others, one row of zeros until a write. */
  region(): RowRegion {
    const region: RowRegion = {
      words: new Uint32Array(0),
      rows: 1,
      firstRow: 0,
      firstRowNode: this.firstRowNode(),
    };
    this.regions.push(region);
    this.layOut();
    return region;
  }

  /** Writes a region's words from its first row, moving later regions as it grows. False for no change. */
  write(region: RowRegion, words: Uint32Array): boolean {
    // Never shrinks: draws of other lengths in one render would each lay out and drop the uploaded texture.
    const rows = Math.max(region.rows, Math.ceil(words.length / ROW_WORDS));
    if (this.hasWriter && rows === region.rows && this.holds(region, words)) return false;
    region.words = words;
    this.hasWriter = true;
    this.settle();
    if (rows === region.rows) this.copy(region);
    else {
      region.rows = rows;
      this.layOut();
    }
    this.texture.needsUpdate = true;
    return true;
  }

  /** Whether the texture holds `words` at the region's first row, and zeros where its last words ended. */
  private holds(region: RowRegion, words: Uint32Array): boolean {
    const data = (this.texture.image as { data: Uint32Array }).data;
    const start = region.firstRow * ROW_WORDS;
    for (let index = 0; index < words.length; index++) if (data[start + index] !== words[index]) return false;
    for (let index = words.length; index < region.words.length; index++)
      if (data[start + index] !== 0) return false;
    return true;
  }

  /** Writes each drawn object's words: the node handler owns onBeforeRender (`WebGLNodesHandler.js:455`). */
  writeEachDraw(region: RowRegion, wordsOf: DrawWords): void {
    // The render of the last draw that read the store, whether or not it wrote words.
    let seenFor: number | undefined;
    this.node.drawWrites.push((frame) => {
      if (frame.renderId === seenFor) return;
      // The handler counts one render for each draw of a node material (`WebGLNodesHandler.js:598`).
      const followsOwnDraw = frame.renderId === (seenFor ?? Number.NaN) + 1;
      seenFor = frame.renderId;
      const words = wordsOf(frame.object!, frame);
      if (!words) return;
      if (this.write(region, words) && followsOwnDraw)
        uploadBetweenDraws(frame.renderer as unknown as THREE.WebGLRenderer, this.texture);
    });
  }

  // Only a store of one region can: the texture holds no other region.
  /** Points each draw at the texture `textureOf` answers, so the draws of many programs read one upload. */
  readEachDraw(region: RowRegion, textureOf: (frame: NodeFrame) => THREE.DataTexture | null): void {
    if (this.regions.length !== 1 || this.regions[0] !== region)
      throw new Error(
        `expected a store of the one region to read another texture, found ${this.regions.length}`
      );
    this.readsOther = true;
    this.node.drawWrites.push((frame) => {
      const texture = textureOf(frame) ?? this.texture;
      this.node.value = texture;
    });
  }

  /** Reads `region` from row `firstRow` of `texture`, which `FrameRows` writes once for every program. */
  readFrom(texture: THREE.DataTexture, region: RowRegion, firstRow: number): void {
    move(region, firstRow);
    this.readsOther = true;
    if (this.node.value !== texture) this.node.value = texture;
  }

  /** The texel at `x` of row `y` of `region`. */
  fetch(region: RowRegion, x: Node, y: Node): Node {
    const texel = tsl(ivec2)(x, tsl(add)(y, region.firstRowNode));
    return this.node.load(texel as never).level(intNode(0) as never) as unknown as Node;
  }

  // With no writer, a store reads one shared zero texture (renderer_canvas_render_rd.cpp:2297).
  private settle(): void {
    if (this.readsOther) return;
    const texture = this.hasWriter ? this.texture : zeroRows(this.texture.image.height);
    if (this.node.value !== texture) this.node.value = texture;
  }

  // The first region stays at row 0: a layout moves only the regions after it.
  protected firstRowNode(): Node {
    return this.regions.length === 0 ? intNode(0) : (uniform(0, 'int') as UniformNode<'int', number>);
  }

  private layOut(): void {
    let firstRow = 0;
    for (const region of this.regions) {
      move(region, firstRow);
      firstRow += region.rows;
    }
    // three allocates a texture's storage once, so a new height takes a new texture.
    this.texture.dispose();
    this.texture.image = { data: new Uint32Array(firstRow * ROW_WORDS), width: ROW_TEXELS, height: firstRow };
    for (const region of this.regions) this.copy(region);
    this.settle();
  }

  private copy(region: RowRegion): void {
    const data = (this.texture.image as { data: Uint32Array }).data;
    const start = region.firstRow * ROW_WORDS;
    data.fill(0, start + region.words.length, start + region.rows * ROW_WORDS).set(region.words, start);
  }
}

/** A store that `FrameRows` places in its texture, at rows that move as the frame's buffers grow. */
export class FrameRowStore extends RowStore {
  protected override firstRowNode(): UniformNode<'int', number> {
    return uniform(0, 'int') as UniformNode<'int', number>;
  }
}

/** @perFrame */
function move(region: RowRegion, firstRow: number): void {
  if (region.firstRow === firstRow) return;
  if (!isUniform(region.firstRowNode))
    throw new Error(
      `expected a region of a frame row store to move to row ${firstRow}, found a region fixed at row 0`
    );
  region.firstRow = firstRow;
  region.firstRowNode.value = firstRow;
}

const isUniform = (node: RowRegion['firstRowNode']): node is UniformNode<'int', number> =>
  (node as { isUniformNode?: boolean }).isUniformNode === true;

/** An unwritten texture of `rows` rows, which three uploads as zeros at its first bind. */
function rowTexture(rows: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint32Array(rows * ROW_WORDS),
    ROW_TEXELS,
    rows,
    THREE.RGBAIntegerFormat,
    THREE.UnsignedIntType
  );
  texture.internalFormat = 'RGBA32UI';
  // three binds a float texture for one never uploaded, and an integer sampler of it fails the draw.
  texture.needsUpdate = true;
  return texture;
}

/** Written only by `zeroRows`: the zero texture of each height, which lives as long as the page. */
const zeroTextures = new Map<number, THREE.DataTexture>();

/** Each zero texture made so far, which the host frees from its renderers when a canvas unmounts. */
export const zeroRowTextures = (): Iterable<THREE.Texture> => zeroTextures.values();

/** One texture of zeros for every store of `rows` rows that no draw has written. */
function zeroRows(rows: number): THREE.DataTexture {
  let texture = zeroTextures.get(rows);
  if (!texture) zeroTextures.set(rows, (texture = rowTexture(rows)));
  return texture;
}

/** The unpack state of a plain row upload, which three's last upload may have left otherwise. */
const UNPACK_PLAIN = [
  ['UNPACK_FLIP_Y_WEBGL', 0],
  ['UNPACK_PREMULTIPLY_ALPHA_WEBGL', 0],
  ['UNPACK_ALIGNMENT', 4],
  ['UNPACK_ROW_LENGTH', 0],
  ['UNPACK_SKIP_PIXELS', 0],
  ['UNPACK_SKIP_ROWS', 0],
] as const;

/** three uploads textures only after a draw of another material (`WebGLRenderer.js:2760`): this uploads. */
function uploadBetweenDraws(renderer: THREE.WebGLRenderer, texture: THREE.DataTexture): void {
  const properties = renderer.properties.get(texture) as {
    __webglTexture?: WebGLTexture;
    __version?: number;
  };
  // Not uploaded by this renderer yet: three allocates and uploads it as it binds it for this draw.
  if (!properties.__webglTexture || properties.__version === undefined) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { data, width, height } = texture.image as { data: Uint32Array; width: number; height: number };
  // Restored after the upload: three skips the texture uniforms of a draw whose material is unchanged.
  // eslint-disable-next-line no-restricted-syntax -- three's state gives no getter for a unit's binding.
  const bound = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
  gl.bindTexture(gl.TEXTURE_2D, properties.__webglTexture);
  for (const [name, value] of UNPACK_PLAIN) renderer.state.pixelStorei(gl[name], value);
  // Every row, not the drawn region's: the version this marks covers the writes of every region.
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, data);
  gl.bindTexture(gl.TEXTURE_2D, bound);
  properties.__version = texture.version;
}
