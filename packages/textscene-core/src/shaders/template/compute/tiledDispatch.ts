import * as THREE from 'three';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { perObject } from '@textscene/utils/perObject';
import type { PassValues } from './drawCompute.js';
import { drawInChunks, type DrawnRegion, type DrawSpend } from './chunkedDraws.js';
import {
  batchPointRanges,
  batchRowsOf,
  canBatch,
  type GroupBatch,
  type TileFootprint,
} from './groupBatches.js';
import { COMPUTE_GROUP_ROW } from './passNames.js';
import type { ComputeTarget, ScatterTarget } from './computePasses.js';
import type { ComputeDraw } from './emitComputePass.js';
import { tileSize, type TileTarget } from './groupTiles.js';
import { layeredTarget } from './layeredTargets.js';
import { pairBytes, TilePairs } from './tilePairs.js';
import { COMPUTE_ATLAS_SIZE, COMPUTE_LAYER, computeOriginName, computeSizeName } from './scatterPasses.js';
import { sharedTextureName } from './sharedArrays.js';
import { writerPlaces, writerTableName } from './writerTiles.js';
import { ENTRY_WRITERS } from './entryFills.js';

/** Where a dispatch stores its one image: a level and layer of a target, `size` texels of it. */
export interface StoredImage {
  readonly target: THREE.WebGLRenderTarget;
  readonly size: readonly [number, number];
  readonly layer?: number;
  readonly mip?: number;
}

/** Where a dispatch stores: its one image, or each image by the name its template gives it. */
export type StoredImages = StoredImage | ReadonlyMap<string, StoredImage>;

/** A shared entry is a 32-bit float in Godot's group memory, so its tile is too. */
const TILE_OPTIONS = {
  type: THREE.FloatType,
  depthBuffer: false,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
} as const;

/** The region's target before a draw names its own. */
const NO_TARGET = new THREE.WebGLRenderTarget(1, 1);

/** A tile that no phase has written yet holds zeros, as no read of it is defined. */
const NO_TILE = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
NO_TILE.needsUpdate = true;
const NO_LAYERS = new THREE.DataArrayTexture(new Float32Array(4), 1, 1, 1);
NO_LAYERS.format = THREE.RGBAFormat;
NO_LAYERS.type = THREE.FloatType;
NO_LAYERS.needsUpdate = true;

const EMPTY_VALUES: PassValues = {};

interface TileVersions {
  current: THREE.Texture | undefined;
  next: THREE.WebGLRenderTarget | undefined;
}

/** Whether a draw binds a resource of GLSL type `type`: a 2D image as a target, a 2D sampler as a texture. */
export const canDrawResource = (type: string): boolean => /^(image|sampler)2D$/.test(type);

/** Whether `run` reads the target back as a result: a texel image of one layer, a tile or a shared array. */
export const canReadBackTarget = (target: ComputeTarget): boolean =>
  target.kind === 'tile' ||
  target.kind === 'shared' ||
  (target.kind === 'image' && target.layer === undefined && target.layers === undefined);

/** One compute stage's draws with a tile per group, run as Godot's one dispatch. Written only by `run`. */
export class TiledDispatch {
  private readonly tiles = new TilePairs();
  private readonly groups = new THREE.Vector3();
  /** Each writer-major array's table by its texture name. */
  private readonly tables = new Map<string, THREE.DataTexture>();
  private readonly entryTables = new Map<ComputeDraw, THREE.DataTexture>();
  /** Each draw's shared inputs, rewritten by each run: a draw reads the same names every run. */
  private readonly sharedInputs = new Map<ComputeDraw, SharedInputs>();
  private readonly workGroups = { gl_NumWorkGroups: this.groups };
  /** A phase reads the prior version, even after another draw in the same phase has written. */
  private readonly versions = new Map<string, TileVersions>();
  /** Only the arrays written this phase change at its barrier. The slots belong to this dispatch. */
  private readonly written: TileVersions[] = [];
  /** The first row of groups of the batch a run draws, which its tiles start from. */
  private readonly batchValues: Record<string, number> = { [COMPUTE_GROUP_ROW]: 0 };
  /** What each draw binds, in order: the template's values, the shared inputs, the placing and the batch. */
  private readonly sources: PassValues[] = [{}, {}, {}, this.batchValues];
  /** What a draw per layer binds: those of a draw, with its layer before the batch. */
  private readonly layerSources: PassValues[] = [{}, {}, {}, { [COMPUTE_LAYER]: 0 }, this.batchValues];
  /** Where each draw lands, rewritten by each draw. */
  private readonly region: DrawnRegion = {
    target: NO_TARGET,
    layer: 0,
    mip: 0,
    firstRow: 0,
    rowCount: Infinity,
  };
  /** The batch of groups a run draws, or nothing when it draws every group at once. Written only by `run`. */
  private batch: GroupBatch | undefined;
  /** The groups whose tiles a run holds: the dispatch's, or a batch's rows of them. */
  private readonly tileGroups: [number, number, number] = [1, 1, 1];
  private readonly ranges: number[] = [];
  /** The run `runPhases` draws. Written only by `run`. */
  private runGroups: readonly [number, number, number] | undefined;
  private runImages: StoredImages | undefined;
  private runSpend: DrawSpend | undefined;

  private readonly isBatchable: boolean;
  /** The bytes the writer and entry tables take once a run builds them, in JS and again on the GPU. */
  readonly tableBytes: number;
  /** The batch rows `batchRows` last found, kept so a dispatch of unchanged size finds no footprint again. */
  private readonly sizedRows: { groups: number[]; sideAtMost: number; rows: number | undefined } = {
    groups: [0, 0, 0],
    sideAtMost: 0,
    rows: undefined,
  };

  constructor(readonly draws: readonly ComputeDraw[]) {
    this.isBatchable = draws.every(({ target }) => canBatch(target));
    this.tableBytes = tableBytesOf(draws);
    for (const { target } of draws) {
      if (target.kind === 'tile' && !this.versions.has(target.array.name))
        this.versions.set(target.array.name, { current: undefined, next: undefined });
    }
  }

  /**
   * Runs the dispatch of `groups` with the inputs `values`, storing into `images`; `spend` may stop it.
   * @perFrame
   */
  run(
    gl: THREE.WebGLRenderer,
    groups: readonly [number, number, number],
    values: PassValues,
    images: StoredImages,
    spend?: DrawSpend
  ): void {
    this.runGroups = groups;
    this.runSpend = spend;
    this.sources[0] = values;
    this.runImages = images;
    this.tiles.startRun();
    try {
      const rows = this.batchRows(groups, gl.capabilities.maxTextureSize);
      if (rows === undefined) this.runWhole(gl, groups);
      else this.runBatches(gl, groups, rows);
    } finally {
      this.versions.forEach(resetTile);
      this.batch = undefined;
      this.batchValues[COMPUTE_GROUP_ROW] = 0;
      this.runGroups = undefined;
      this.runImages = undefined;
      this.runSpend = undefined;
      this.sources[0] = EMPTY_VALUES;
      this.layerSources[0] = EMPTY_VALUES;
    }
  }

  /**
   * The rows of groups a batch of `groups` takes, nothing for all at once, or 0 where no batch fits.
   * @perFrame
   */
  batchRows(groups: readonly [number, number, number], sideAtMost: number): number | undefined {
    if (this.versions.size === 0) return undefined;
    const sized = this.sizedRows;
    if (sized.groups[0] === groups[0] && sized.groups[1] === groups[1] && sized.groups[2] === groups[2])
      if (sized.sideAtMost === sideAtMost) return sized.rows;
    const rows = batchRowsOf(this.footprintOf, groups, sideAtMost);
    sized.groups[0] = groups[0];
    sized.groups[1] = groups[1];
    sized.groups[2] = groups[2];
    sized.sideAtMost = sideAtMost;
    sized.rows = rows === undefined || this.isBatchable ? rows : 0;
    return sized.rows;
  }

  /** @perFrame */
  private runWhole(gl: THREE.WebGLRenderer, groups: readonly [number, number, number]): void {
    this.tileGroups[0] = groups[0];
    this.tileGroups[1] = groups[1];
    this.tileGroups[2] = groups[2];
    // The passes of a phase draw into the same tile, so no draw may clear it.
    drawOffscreen(gl, this.runPhases, gl);
  }

  /**
   * Each batch of `rows` rows of groups in turn, its tiles empty at its start as a dispatch's are.
   * @perFrame
   */
  private runBatches(gl: THREE.WebGLRenderer, groups: readonly [number, number, number], rows: number): void {
    if (rows === 0) throw new Error(`expected tiles a row of ${groups[0]} groups fills to fit the device`);
    const groupsY = groups[1];
    const batch: GroupBatch = { z: 0, firstRow: 0, rows };
    this.batch = batch;
    for (batch.z = 0; batch.z < groups[2]; batch.z++) {
      for (batch.firstRow = 0; batch.firstRow < groupsY; batch.firstRow += rows) {
        batch.rows = Math.min(rows, groupsY - batch.firstRow);
        // A batch's tiles start empty, so an earlier batch's pair of another extent may be freed for its own.
        this.tiles.startRun();
        this.batchValues[COMPUTE_GROUP_ROW] = batch.firstRow + batch.z * groupsY;
        this.tileGroups[0] = groups[0];
        this.tileGroups[1] = batch.rows;
        this.tileGroups[2] = 1;
        drawOffscreen(gl, this.runPhases, gl);
        this.versions.forEach(resetTile);
      }
    }
  }

  /** @perFrame */
  private readonly runPhases = (gl: THREE.WebGLRenderer): void => {
    const { versions, written, draws } = this;
    const groups = this.runGroups!;
    let writeCount = 0;
    let phase = -1;
    for (let index = 0; index < draws.length; index++) {
      const draw = draws[index]!;
      const target = draw.target;
      if (writeCount && (target.kind !== 'tile' || target.phase !== phase)) {
        for (let i = 0; i < writeCount; i++) keepWritten(written[i]!);
        writeCount = 0;
      }
      if (target.kind === 'tile' && target.fill === 'writer' && target.writers) this.updateTable(draw);
      this.sources[1] = this.sharedOf(draw);
      if (target.kind === 'tile') {
        phase = target.phase;
        const tile = versions.get(target.array.name)!;
        if (!tile.next) {
          tile.next = this.nextTile(gl, draw, tile.current);
          written[writeCount++] = tile;
        }
        this.drawTile(gl, draw, groups, tile.next);
      } else if (target.kind === 'scatter') this.drawScatter(gl, draw, groups);
      else this.drawImage(gl, draw, groups, imageNamed(this.runImages!, imageNameOf(target)));
    }
  };

  /**
   * The table of the writer-major array `draw` fills.
   * @perFrame
   */
  private updateTable(draw: ComputeDraw): void {
    const target = draw.target as WriterTarget;
    const name = tableNameOf(target.array);
    if (!this.tables.has(name)) this.tables.set(name, writerTable(target, draw.groupSize[0]));
  }

  /**
   * Each array's latest tile, each writer table and an entry fill's table, for each texture of the draw.
   * @perFrame
   */
  private sharedOf(draw: ComputeDraw): PassValues {
    let inputs = this.sharedInputs.get(draw);
    if (!inputs) {
      inputs = { reads: sharedReadsOf(draw), values: {} };
      this.sharedInputs.set(draw, inputs);
    }
    const { reads, values } = inputs;
    for (let index = 0; index < reads.length; index++) {
      const { name, array, isLayered } = reads[index]!;
      const table = this.tables.get(name);
      if (table) values[name] = table;
      if (array !== undefined)
        values[name] = this.versions.get(array)?.current ?? (isLayered ? NO_LAYERS : NO_TILE);
    }
    const entryTable = this.entryTable(draw);
    if (entryTable) values[ENTRY_WRITERS] = entryTable;
    return values;
  }

  /**
   * An entry fill's table of each entry's writer: its local index, or -1, and its write's ordinal.
   * @perFrame
   */
  private entryTable(draw: ComputeDraw): THREE.DataTexture | undefined {
    const target = draw.target;
    if (target.kind !== 'tile' || target.fill !== 'entry') return undefined;
    let texture = this.entryTables.get(draw);
    if (!texture) {
      texture = entryTableOf(target);
      this.entryTables.set(draw, texture);
    }
    return texture;
  }

  /**
   * The array's other target, holding the entries of its version before this phase.
   * @perFrame
   */
  private nextTile(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    before: THREE.Texture | undefined
  ): THREE.WebGLRenderTarget {
    const { array } = draw.target as TileTarget;
    const extent = tileExtent(draw, this.tileGroups);
    const pair = this.tiles.pairFor(array.name, extent, writerLayersOf(draw), tileTarget);
    const tile = pair[0].texture === before ? pair[1] : pair[0];
    // A writer or entry fill draws every entry, so only a point fill keeps the entries before it.
    if (before && !(draw.target as TileTarget).fill) copyTexels(gl, before, tile);
    return tile;
  }

  /** @perFrame */
  private drawTile(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    tile: THREE.WebGLRenderTarget
  ): void {
    this.sources[2] = this.placing(draw, groups, tile.width, tile.height);
    const layers = writerLayersOf(draw);
    // A writer fill draws a colour into each layer of its tile.
    const drawn = layers === undefined ? tile : layeredTarget(gl, tile, 0, layerIndices(layers));
    this.drawBatched(gl, draw, this.sources, drawn, 0, 0);
  }

  /** @perFrame */
  private drawImage(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    { target, size, layer = 0, mip = 0 }: StoredImage
  ): void {
    this.sources[2] = this.placing(draw, groups, size[0], size[1]);
    const stored = draw.target.kind === 'image' ? draw.target : undefined;
    if (stored?.isEachLayer) return this.drawEachLayer(gl, draw, target, mip);
    if (stored?.layers) {
      const layers = layeredTarget(gl, target, mip, layersFrom(stored.layers, layer));
      return this.drawBatched(gl, draw, this.sources, layers, 0, 0);
    }
    // A pass of one constant layer of an `image2DArray` draws that layer of the image's layers.
    this.drawBatched(gl, draw, this.sources, target, layer + (stored?.layer ?? 0), mip);
  }

  /**
   * A draw into each layer of a 3D target, the layer drawn giving the invocation's `z`.
   * @perFrame
   */
  private drawEachLayer(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    target: THREE.WebGLRenderTarget,
    mip: number
  ): void {
    const sources = this.layerSources;
    sources[0] = this.sources[0]!;
    sources[1] = this.sources[1]!;
    sources[2] = this.sources[2]!;
    this.drawLayers(gl, draw, target, 0, target.depth, mip);
  }

  /**
   * A point draw per image the scatter stores into, and per array layer where its stores name one.
   * @perFrame
   */
  private drawScatter(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number]
  ): void {
    const { images, isLayered } = draw.target as ScatterTarget;
    const sources = this.layerSources;
    sources[0] = this.sources[0]!;
    sources[1] = this.sources[1]!;
    for (let index = 0; index < images.length; index++) {
      const { target, size, layer = 0, mip = 0 } = imageNamed(this.runImages!, images[index]);
      draw.dispatch!(invocationsOf(draw, groups));
      sources[2] = scatterAtlasOf(size[0], size[1], index, images.length);
      this.drawLayers(gl, draw, target, layer, isLayered ? target.depth : 1, mip);
    }
  }

  /**
   * `count` draws of the layer sources from `first`, each giving `compute_layer` its count from 0.
   * @perFrame
   */
  private drawLayers(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    target: THREE.WebGLRenderTarget,
    first: number,
    count: number,
    mip: number
  ): void {
    const sources = this.layerSources;
    const layerValue = sources[3] as Record<string, number>;
    for (let drawn = 0; drawn < count; drawn++) {
      layerValue[COMPUTE_LAYER] = drawn;
      this.drawBatched(gl, draw, sources, target, first + drawn, mip);
    }
  }

  /**
   * Draws into `layer` and `mip` of `target` the batch's points or rows, in chunks.
   * @perFrame
   */
  private drawBatched(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    sources: readonly PassValues[],
    target: THREE.WebGLRenderTarget,
    layer: number,
    mip: number
  ): void {
    const { region, batch } = this;
    region.target = target;
    region.layer = layer;
    region.mip = mip;
    region.firstRow = 0;
    region.rowCount = Infinity;
    if (batch && draw.dispatch) return this.drawPointBatch(gl, draw, sources, batch);
    if (batch && draw.target.kind === 'image') {
      region.firstRow = batch.firstRow * draw.groupSize[1];
      region.rowCount = batch.rows * draw.groupSize[1];
    }
    drawInChunks(gl, draw, sources, region, this.runSpend);
  }

  /**
   * The point ranges of the batch's invocations, each drawn in chunks.
   * @perFrame
   */
  private drawPointBatch(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    sources: readonly PassValues[],
    batch: GroupBatch
  ): void {
    const geometry = draw.mesh.geometry;
    const { start, count } = geometry.drawRange;
    const isPerGroup = draw.target.kind === 'scatter' && draw.target.local !== undefined;
    const { ranges } = this;
    const rangeCount = batchPointRanges(batch, this.runGroups!, draw.groupSize, isPerGroup, ranges);
    try {
      for (let index = 0; index < rangeCount; index++) {
        geometry.setDrawRange(ranges[index * 2]!, ranges[index * 2 + 1]!);
        drawInChunks(gl, draw, sources, this.region, this.runSpend);
      }
    } finally {
      geometry.setDrawRange(start, count);
    }
  }

  /**
   * A point draw's points and atlas, or a fragment draw's groups.
   * @perFrame
   */
  private placing(
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    width: number,
    height: number
  ): PassValues {
    if (!draw.dispatch) {
      this.groups.set(groups[0], groups[1], groups[2]);
      return this.workGroups;
    }
    draw.dispatch(invocationsOf(draw, groups));
    return atlasOf(width, height);
  }

  /**
   * What the tile pairs of a dispatch of `groups` hold.
   * @notPerFrame found once for each size of a dispatch, which `batchRows` keeps
   */
  readonly footprintOf = (groups: readonly [number, number, number]): TileFootprint => {
    const counted = new Set<string>();
    let bytes = 0;
    let width = 0;
    let height = 0;
    for (const draw of this.draws) {
      const { target } = draw;
      if (target.kind !== 'tile' || counted.has(target.array.name)) continue;
      counted.add(target.array.name);
      const [columns, rows] = tileExtent(draw, groups);
      bytes += pairBytes(columns, rows, writerLayersOf(draw));
      width = Math.max(width, columns);
      height = Math.max(height, rows);
    }
    return { bytes, width, height };
  };

  /** The bytes the tile targets this keeps between runs take on the GPU. */
  get tileBytes(): number {
    return this.tiles.heldBytes;
  }

  dispose(): void {
    this.tiles.dispose();
    this.tables.forEach(disposeTexture);
    this.tables.clear();
    this.entryTables.forEach(disposeTexture);
    this.entryTables.clear();
    this.sharedInputs.clear();
  }
}

const extent: [number, number] = [0, 0];

/**
 * The texels of a tile target: a group's tile per group, or a layer of the invocations per write.
 * @perFrame
 */
function tileExtent(draw: ComputeDraw, groups: readonly [number, number, number]): readonly [number, number] {
  const target = draw.target as TileTarget;
  if (target.fill !== 'writer') {
    const tile = tileSizeOf(target.array);
    extent[0] = groups[0] * tile.width;
    extent[1] = groups[1] * groups[2] * tile.height;
    return extent;
  }
  if (groups[2] !== 1)
    throw new Error(`expected a dispatch one group deep for a writer-major tile, got ${groups[2]}`);
  const invocations = invocationsOf(draw, groups);
  extent[0] = invocations[0];
  extent[1] = invocations[1];
  return extent;
}

type WriterTarget = TileTarget & { writers: readonly number[]; layers: number };

/** A table's texel holds four floats, and its data stays in JS beside the GPU's copy. */
const TABLE_ENTRY_BYTES = 16 * 2;

/** Writer tables are one per array, as `updateTable` keys them; entry tables are one per draw. */
function tableBytesOf(draws: readonly ComputeDraw[]): number {
  const tabled = new Set<string>();
  let entries = 0;
  for (const { target } of draws) {
    if (target.kind !== 'tile' || !target.writers) continue;
    if (target.fill === 'writer') {
      if (tabled.has(target.array.name)) continue;
      tabled.add(target.array.name);
    }
    entries += target.writers.length;
  }
  return entries * TABLE_ENTRY_BYTES;
}

const tableNameOf = perObject((array: TileTarget['array']) => writerTableName(array.name));
const tileSizeOf = perObject(tileSize);

/** @notPerFrame a writer-major array gets its table once, at its first run */
function writerTable(target: WriterTarget, x: number): THREE.DataTexture {
  const places = writerPlaces(target, x);
  const texture = new THREE.DataTexture(places, target.writers.length, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

/** A writer fill's layers, a layer per write of its invocation, or nothing for any other draw. */
function writerLayersOf({ target }: ComputeDraw): number | undefined {
  return target.kind === 'tile' && target.fill === 'writer' ? target.layers : undefined;
}

/** A texture a draw reads: a writer table by its name, or the array whose latest tile it reads. */
interface SharedRead {
  readonly name: string;
  readonly array: string | undefined;
  readonly isLayered: boolean;
}

interface SharedInputs {
  readonly reads: readonly SharedRead[];
  readonly values: Record<string, unknown>;
}

/** @notPerFrame a draw's reads are listed once, at its first run */
function sharedReadsOf(draw: ComputeDraw): SharedRead[] {
  return [...draw.textures].map(([name, node]) => {
    const array = name.startsWith('compute_shared_') ? name.slice('compute_shared_'.length) : undefined;
    const isShared = array !== undefined && sharedTextureName(array) === name;
    return { name, array: isShared ? array : undefined, isLayered: isLayered(node.value as THREE.Texture) };
  });
}

const invocations: [number, number, number] = [0, 0, 0];

/**
 * A dispatch draws whole groups: its invocations are the groups by the group size.
 * @perFrame
 */
function invocationsOf(
  draw: ComputeDraw,
  groups: readonly [number, number, number]
): readonly [number, number, number] {
  const size = draw.groupSize;
  invocations[0] = groups[0] * size[0];
  invocations[1] = groups[1] * size[1];
  invocations[2] = groups[2] * size[2];
  return invocations;
}

const atlasSize = new THREE.Vector2();
const wholeAtlas: PassValues = {
  [COMPUTE_ATLAS_SIZE]: atlasSize,
  [computeOriginName(0)]: new THREE.Vector2(0, 0),
  [computeSizeName(0)]: atlasSize,
};

/**
 * A point pass of one image: the image is its whole atlas.
 * @perFrame
 */
function atlasOf(width: number, height: number): PassValues {
  atlasSize.set(width, height);
  return wholeAtlas;
}

/**
 * Makes the tile written in one phase visible to later phases.
 * @perFrame
 */
function keepWritten(tile: TileVersions): void {
  if (!tile.next) return;
  tile.current = tile.next.texture;
  tile.next = undefined;
}

/** @perFrame */
function resetTile(tile: TileVersions): void {
  tile.current = undefined;
  tile.next = undefined;
}

/** Image counts and layer counts that keep their lists; past it, the one made longest ago goes. */
const COUNTS_KEPT = 32;

/** Each image count's atlas, made once: the drawn image fills it and the others hold no texel. */
// eslint-disable-next-line no-restricted-syntax -- COUNTS_KEPT bounds it
const scatterAtlases = new Map<number, ScatterAtlas>();

interface ScatterAtlas {
  readonly values: PassValues;
  readonly size: THREE.Vector2;
  readonly sizes: readonly THREE.Vector2[];
}

/**
 * A point draw into image `index` of `count`: it is the whole atlas, and the others hold no texel.
 * @perFrame
 */
function scatterAtlasOf(width: number, height: number, index: number, count: number): PassValues {
  const atlas = scatterAtlases.get(count) ?? newScatterAtlas(count);
  atlas.size.set(width, height);
  for (let image = 0; image < count; image++)
    atlas.sizes[image]!.copy(image === index ? atlas.size : NO_SIZE);
  return atlas.values;
}

const NO_SIZE = new THREE.Vector2(0, 0);

/** @notPerFrame an image count gets its atlas once */
function newScatterAtlas(count: number): ScatterAtlas {
  const size = new THREE.Vector2();
  const sizes = Array.from({ length: count }, () => new THREE.Vector2());
  const values: Record<string, unknown> = { [COMPUTE_ATLAS_SIZE]: size };
  sizes.forEach((imageSize, image) => {
    values[computeOriginName(image)] = new THREE.Vector2(0, 0);
    values[computeSizeName(image)] = imageSize;
  });
  const atlas = { values, size, sizes };
  keepAtMost(scatterAtlases, COUNTS_KEPT - 1);
  scatterAtlases.set(count, atlas);
  return atlas;
}

/**
 * The image a draw stores into: the dispatch's one image, or the one its template names.
 * @perFrame
 */
function imageNamed(images: StoredImages, name: string | undefined): StoredImage {
  if (!(images instanceof Map)) return images as StoredImage;
  const image = name === undefined ? undefined : images.get(name);
  if (!image) throw new Error(`expected a stored image named ${name ?? '(none)'}, found none`);
  return image;
}

const imageNameOf = (target: ComputeTarget) => (target.kind === 'image' ? target.name : undefined);

/** Each layer list's lists from a first layer, made once. */
const shiftsOf = perObject((_layers: readonly number[]) => new Map<number, readonly number[]>());

/**
 * `layers` moved up by `first`, the image's own first layer.
 * @perFrame
 */
function layersFrom(layers: readonly number[], first: number): readonly number[] {
  if (first === 0) return layers;
  const shifts = shiftsOf(layers);
  return shifts.get(first) ?? newShift(layers, first, shifts);
}

/** @notPerFrame a layer list gets each shift once */
function newShift(
  layers: readonly number[],
  first: number,
  shifts: Map<number, readonly number[]>
): readonly number[] {
  const shifted = layers.map((layer) => layer + first);
  shifts.set(first, shifted);
  return shifted;
}

const disposeTexture = (texture: THREE.Texture) => texture.dispose();

/** Deletes the entries made longest ago until `map` holds at most `size`. */
function keepAtMost(map: Map<number, unknown>, size: number): void {
  while (map.size > size) map.delete(map.keys().next().value!);
}

/** Each layer count's layer indices, made once. */
// eslint-disable-next-line no-restricted-syntax -- COUNTS_KEPT bounds it
const layerIndicesBySize = new Map<number, readonly number[]>();

/** @perFrame */
function layerIndices(layers: number): readonly number[] {
  return layerIndicesBySize.get(layers) ?? newLayerIndices(layers);
}

/** @notPerFrame a layer count gets its indices once */
function newLayerIndices(layers: number): readonly number[] {
  const indices = Array.from({ length: layers }, (_, layer) => layer);
  keepAtMost(layerIndicesBySize, COUNTS_KEPT - 1);
  layerIndicesBySize.set(layers, indices);
  return indices;
}

/** A writer fill's tile holds a layer per write; any other tile is flat. */
function tileTarget(columns: number, rows: number, layers: number | undefined): THREE.WebGLRenderTarget {
  return layers === undefined
    ? new THREE.WebGLRenderTarget(columns, rows, TILE_OPTIONS)
    : new THREE.WebGLArrayRenderTarget(columns, rows, layers, TILE_OPTIONS);
}

/**
 * An entry fill's table of each entry's writer: its local index, or -1, and its write's ordinal.
 * @notPerFrame an entry fill builds its table once, at its first run
 */
function entryTableOf(target: TileTarget): THREE.DataTexture {
  const places = new Float32Array(target.writers!.length * 4);
  target.writers!.forEach((writer, entry) => {
    places[entry * 4] = writer < 0 ? -1 : Math.floor(writer / target.layers!);
    places[entry * 4 + 1] = writer < 0 ? -1 : writer % target.layers!;
  });
  const texture = new THREE.DataTexture(places, places.length / 4, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

const isLayered = (texture: THREE.Texture) =>
  (texture as THREE.Texture & { isDataArrayTexture?: boolean }).isDataArrayTexture === true;
