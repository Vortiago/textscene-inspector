import * as THREE from 'three';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { drawComputeReading, type PassValues } from './drawCompute.js';
import type { ComputeTarget, ScatterTarget } from './computePasses.js';
import type { ComputeDraw } from './emitComputePass.js';
import { tileSize, type TileTarget } from './groupTiles.js';
import { layeredTarget } from './layeredTargets.js';
import { TilePairs, type TilePair } from './tilePairs.js';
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

/** A tile that no phase has written yet holds zeros, as no read of it is defined. */
const NO_TILE = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
NO_TILE.needsUpdate = true;
const NO_LAYERS = new THREE.DataArrayTexture(new Float32Array(4), 1, 1, 1);
NO_LAYERS.format = THREE.RGBAFormat;
NO_LAYERS.type = THREE.FloatType;
NO_LAYERS.needsUpdate = true;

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

  constructor(readonly draws: readonly ComputeDraw[]) {}

  /** Runs the dispatch of `groups` with the template's inputs `values`, storing into `images`. */
  run(
    gl: THREE.WebGLRenderer,
    groups: readonly [number, number, number],
    values: PassValues,
    images: StoredImages
  ): void {
    // The passes of a phase draw into the same tile, so no draw may clear it.
    drawOffscreen(gl, () => this.runPhases(gl, groups, values, images));
  }

  private runPhases(
    gl: THREE.WebGLRenderer,
    groups: readonly [number, number, number],
    values: PassValues,
    images: StoredImages
  ): void {
    const current = new Map<string, THREE.Texture>();
    const next = new Map<string, THREE.WebGLRenderTarget>();
    let phase = -1;
    for (const draw of this.draws) {
      const target = draw.target;
      if (target.kind !== 'tile' || target.phase !== phase) {
        for (const [name, written] of next) current.set(name, written.texture);
        next.clear();
      }
      if (target.kind === 'tile' && target.fill === 'writer' && target.writers) this.updateTable(draw);
      const shared = this.sharedOf(draw, current);
      if (target.kind === 'tile') {
        phase = target.phase;
        const tile = next.get(target.array.name) ?? this.nextTile(gl, draw, groups, current, next);
        this.drawTile(gl, draw, groups, [values, shared], tile);
      } else if (target.kind === 'scatter') this.drawScatter(gl, draw, groups, [values, shared], images);
      else this.drawImage(gl, draw, groups, [values, shared], imageNamed(images, target));
    }
  }

  /** The table of the writer-major array `draw` fills. */
  private updateTable(draw: ComputeDraw): void {
    const target = draw.target as TileTarget & { writers: readonly number[]; layers: number };
    const name = writerTableName(target.array.name);
    if (this.tables.has(name)) return;
    const places = writerPlaces(target, draw.groupSize[0]);
    const texture = new THREE.DataTexture(
      places,
      target.writers.length,
      1,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    texture.needsUpdate = true;
    this.tables.set(name, texture);
  }

  /** Each array's latest tile, each writer table and an entry fill's table, for each texture of the draw. */
  private sharedOf(draw: ComputeDraw, current: ReadonlyMap<string, THREE.Texture>): PassValues {
    let inputs = this.sharedInputs.get(draw);
    if (!inputs) {
      inputs = { reads: sharedReadsOf(draw), values: {} };
      this.sharedInputs.set(draw, inputs);
    }
    const { reads, values } = inputs;
    for (const { name, array, isLayered } of reads) {
      const table = this.tables.get(name);
      if (table) values[name] = table;
      if (array !== undefined) values[name] = current.get(array) ?? (isLayered ? NO_LAYERS : NO_TILE);
    }
    const entryTable = this.entryTable(draw);
    if (entryTable) values[ENTRY_WRITERS] = entryTable;
    return values;
  }

  /** An entry fill's table of each entry's writer: its local index, or -1, and its write's ordinal. */
  private entryTable(draw: ComputeDraw): THREE.DataTexture | undefined {
    const target = draw.target;
    if (target.kind !== 'tile' || target.fill !== 'entry') return undefined;
    let texture = this.entryTables.get(draw);
    if (!texture) {
      const places = new Float32Array(target.writers!.length * 4);
      target.writers!.forEach((writer, entry) => {
        places[entry * 4] = writer < 0 ? -1 : Math.floor(writer / target.layers!);
        places[entry * 4 + 1] = writer < 0 ? -1 : writer % target.layers!;
      });
      texture = new THREE.DataTexture(places, places.length / 4, 1, THREE.RGBAFormat, THREE.FloatType);
      texture.needsUpdate = true;
      this.entryTables.set(draw, texture);
    }
    return texture;
  }

  /** The array's other target, holding the entries of its version before this phase. */
  private nextTile(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    current: ReadonlyMap<string, THREE.Texture>,
    next: Map<string, THREE.WebGLRenderTarget>
  ): THREE.WebGLRenderTarget {
    const { array } = draw.target as TileTarget;
    const pair = this.pairFor(draw, groups);
    const before = current.get(array.name);
    const tile = pair[0].texture === before ? pair[1] : pair[0];
    // A writer or entry fill draws every entry, so only a point fill keeps the entries before it.
    if (before && !(draw.target as TileTarget).fill) copyTexels(gl, before, tile);
    next.set(array.name, tile);
    return tile;
  }

  private pairFor(draw: ComputeDraw, groups: readonly [number, number, number]): TilePair {
    const layers = writerLayersOf(draw);
    return this.tiles.pairFor(
      (draw.target as TileTarget).array.name,
      tileExtent(draw, groups),
      (columns, rows) =>
        layers === undefined
          ? new THREE.WebGLRenderTarget(columns, rows, TILE_OPTIONS)
          : new THREE.WebGLArrayRenderTarget(columns, rows, layers, TILE_OPTIONS)
    );
  }

  private drawTile(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    inputs: readonly PassValues[],
    tile: THREE.WebGLRenderTarget
  ): void {
    const placing = this.placing(draw, groups, [tile.width, tile.height]);
    const layers = writerLayersOf(draw);
    // A writer fill draws a colour into each layer of its tile.
    const drawn = layers === undefined ? tile : layeredTarget(gl, tile, 0, [...Array(layers).keys()]);
    drawComputeReading(gl, draw, [...inputs, placing], drawn);
  }

  private drawImage(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    inputs: readonly PassValues[],
    { target, size, layer = 0, mip = 0 }: StoredImage
  ): void {
    const placing = this.placing(draw, groups, size);
    const layers = draw.target.kind === 'image' ? draw.target.layers : undefined;
    if (layers) {
      const stored = layeredTarget(
        gl,
        target,
        mip,
        layers.map((drawn) => layer + drawn)
      );
      return drawComputeReading(gl, draw, [...inputs, placing], stored);
    }
    // A pass of one constant layer of an `image2DArray` draws that layer of the image's layers.
    const storedLayer = draw.target.kind === 'image' ? (draw.target.layer ?? 0) : 0;
    drawComputeReading(gl, draw, [...inputs, placing], target, layer + storedLayer, mip);
  }

  /** A point draw per image the scatter stores into, and per array layer where its stores name one. */
  private drawScatter(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    inputs: readonly PassValues[],
    images: StoredImages
  ): void {
    const target = draw.target as ScatterTarget;
    target.images.forEach((name, index) => {
      const { target: stored, size, layer = 0, mip = 0 } = imageNamed(images, { kind: 'image', name });
      draw.dispatch!(invocationsOf(draw, groups));
      const atlas = atlasOf(size, index, target.images.length);
      const layers = target.isLayered ? stored.depth : 1;
      for (let drawn = 0; drawn < layers; drawn++)
        drawComputeReading(
          gl,
          draw,
          [...inputs, atlas, { [COMPUTE_LAYER]: drawn }],
          stored,
          layer + drawn,
          mip
        );
    });
  }

  /** A point draw's points and atlas, or a fragment draw's groups. */
  private placing(
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    size: readonly [number, number]
  ): PassValues {
    if (!draw.dispatch) {
      this.groups.set(...groups);
      return this.workGroups;
    }
    draw.dispatch(invocationsOf(draw, groups));
    return atlasOf(size);
  }

  dispose(): void {
    this.tiles.dispose();
    for (const texture of this.tables.values()) texture.dispose();
    this.tables.clear();
    for (const texture of this.entryTables.values()) texture.dispose();
    this.entryTables.clear();
    this.sharedInputs.clear();
  }
}

/** The texels of a tile target: a group's tile per group, or a layer of the invocations per write. */
function tileExtent(draw: ComputeDraw, groups: readonly [number, number, number]): [number, number] {
  const target = draw.target as TileTarget;
  const [x, y, z] = groups;
  if (target.fill !== 'writer') {
    const { width, height } = tileSize(target.array);
    return [x * width, y * z * height];
  }
  if (z !== 1) throw new Error(`expected a dispatch one group deep for a writer-major tile, got ${z}`);
  const [columns, rows] = invocationsOf(draw, groups);
  return [columns, rows];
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

function sharedReadsOf(draw: ComputeDraw): SharedRead[] {
  return [...draw.textures].map(([name, node]) => {
    const array = name.startsWith('compute_shared_') ? name.slice('compute_shared_'.length) : undefined;
    const isShared = array !== undefined && sharedTextureName(array) === name;
    return { name, array: isShared ? array : undefined, isLayered: isLayered(node.value as THREE.Texture) };
  });
}

/** A dispatch draws whole groups: its invocations are the groups by the group size. */
function invocationsOf(
  draw: ComputeDraw,
  [x, y, z]: readonly [number, number, number]
): [number, number, number] {
  const [sx, sy, sz] = draw.groupSize;
  return [x * sx, y * sy, z * sz];
}

/** A point draw into image `index` of `count`: it is the whole atlas, and the others hold no texel. */
function atlasOf([width, height]: readonly [number, number], index = 0, count = 1): PassValues {
  const size = new THREE.Vector2(width, height);
  const values: Record<string, unknown> = { [COMPUTE_ATLAS_SIZE]: size };
  for (let image = 0; image < count; image++) {
    values[computeOriginName(image)] = new THREE.Vector2(0, 0);
    values[computeSizeName(image)] = image === index ? size : new THREE.Vector2(0, 0);
  }
  return values;
}

/** The image a draw stores into: the dispatch's one image, or the one its template names. */
function imageNamed(images: StoredImages, target: ComputeTarget): StoredImage {
  if (!(images instanceof Map)) return images as StoredImage;
  const name = target.kind === 'image' ? target.name : undefined;
  const image = name === undefined ? undefined : images.get(name);
  if (!image) throw new Error(`expected a stored image for a ${target.kind} pass ${name ?? ''}, found none`);
  return image;
}

const isLayered = (texture: THREE.Texture) =>
  (texture as THREE.Texture & { isDataArrayTexture?: boolean }).isDataArrayTexture === true;
