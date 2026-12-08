import * as THREE from 'three';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { drawCompute, type PassValues } from './drawCompute.js';
import type { ComputeTarget, ScatterTarget } from './computePasses.js';
import type { ComputeDraw } from './emitComputePass.js';
import { tileSize, type TileTarget } from './groupTiles.js';
import { layeredTarget } from './layeredTargets.js';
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

/** One compute stage's draws with a tile per group, run as Godot's one dispatch. Written only by `run`. */
export class TiledDispatch {
  private readonly tiles = new Map<string, [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]>();
  private readonly groups = new THREE.Vector3();
  /** Each writer-major array's table by its texture name, for a layer `rows` high. */
  private readonly tables = new Map<string, { rows: number; texture: THREE.DataTexture }>();
  private readonly entryTables = new Map<ComputeDraw, THREE.DataTexture>();
  /** Each writer fill's target of a colour per write, which its draw's layers are copied from. */
  private readonly writerTargets = new Map<ComputeDraw, THREE.WebGLRenderTarget>();

  constructor(private readonly draws: readonly ComputeDraw[]) {}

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
      if (target.kind === 'tile' && target.fill === 'writer' && target.writers)
        this.updateTable(draw, groups);
      const shared = { ...sharedValues(draw, current, this.tables), ...this.entryWriters(draw) };
      if (target.kind === 'tile') {
        phase = target.phase;
        const tile = next.get(target.array.name) ?? this.nextTile(gl, draw, groups, current, next);
        this.drawTile(gl, draw, groups, { ...values, ...shared }, tile);
      } else if (target.kind === 'scatter')
        this.drawScatter(gl, draw, groups, { ...values, ...shared }, images);
      else this.drawImage(gl, draw, groups, { ...values, ...shared }, imageNamed(images, target));
    }
  }

  /** The table of the writer-major array `draw` fills, for the rows of the dispatch of `groups`. */
  private updateTable(draw: ComputeDraw, groups: readonly [number, number, number]): void {
    const target = draw.target as TileTarget & { writers: readonly number[]; layers: number };
    const name = writerTableName(target.array.name);
    const rows = invocationsOf(draw, groups)[1];
    if (this.tables.get(name)?.rows === rows) return;
    this.tables.get(name)?.texture.dispose();
    const places = writerPlaces(target, draw.groupSize[0], rows);
    const texture = new THREE.DataTexture(
      places,
      target.writers.length,
      1,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    texture.needsUpdate = true;
    this.tables.set(name, { rows, texture });
  }

  /** An entry fill's table of each entry's writer: its local index, or -1, and its write's ordinal. */
  private entryWriters(draw: ComputeDraw): PassValues {
    const target = draw.target;
    if (target.kind !== 'tile' || target.fill !== 'entry') return {};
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
    return { [ENTRY_WRITERS]: texture };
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

  private pairFor(draw: ComputeDraw, groups: readonly [number, number, number]) {
    const { array } = draw.target as TileTarget;
    const [columns, rows] = tileExtent(draw, groups);
    const held = this.tiles.get(array.name);
    if (held && held[0].width === columns && held[0].height === rows) return held;
    held?.forEach((target) => target.dispose());
    const pair: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
      new THREE.WebGLRenderTarget(columns, rows, TILE_OPTIONS),
      new THREE.WebGLRenderTarget(columns, rows, TILE_OPTIONS),
    ];
    this.tiles.set(array.name, pair);
    return pair;
  }

  private drawTile(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    values: PassValues,
    tile: THREE.WebGLRenderTarget
  ): void {
    const placing = this.placing(draw, groups, [tile.width, tile.height]);
    const layers = (draw.target as TileTarget).fill === 'writer' ? (draw.target as TileTarget).layers! : 1;
    if (layers === 1) return drawCompute(gl, draw, present(draw, { ...values, ...placing }), tile);
    const colors = this.writerTarget(draw, tile.width, tile.height / layers, layers);
    drawCompute(gl, draw, present(draw, { ...values, ...placing }), colors);
    colors.textures.forEach((layer, index) => copyTexels(gl, layer, tile, { y: index * colors.height }));
  }

  /** One draw writes a layer per colour, where a layer each costs a run of the phase per write. */
  private writerTarget(draw: ComputeDraw, columns: number, rows: number, layers: number) {
    const held = this.writerTargets.get(draw);
    if (held && held.width === columns && held.height === rows) return held;
    held?.dispose();
    const colors = new THREE.WebGLRenderTarget(columns, rows, { ...TILE_OPTIONS, count: layers });
    this.writerTargets.set(draw, colors);
    return colors;
  }

  private drawImage(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    values: PassValues,
    { target, size, layer = 0, mip = 0 }: StoredImage
  ): void {
    const placing = this.placing(draw, groups, size);
    const layers = draw.target.kind === 'image' ? draw.target.layers : undefined;
    if (layers)
      return this.drawLayers(gl, draw, { ...values, ...placing }, { target, size, layer, mip }, layers);
    // A pass of one constant layer of an `image2DArray` draws that layer of the image's layers.
    const storedLayer = draw.target.kind === 'image' ? (draw.target.layer ?? 0) : 0;
    drawCompute(gl, draw, present(draw, { ...values, ...placing }), target, layer + storedLayer, mip);
  }

  /** The layers `layers` of an `image2DArray`, drawn once with a colour into each. */
  private drawLayers(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    values: PassValues,
    { target, layer = 0, mip = 0 }: StoredImage,
    layers: readonly number[]
  ): void {
    const stored = layeredTarget(
      gl,
      target,
      mip,
      layers.map((drawn) => layer + drawn)
    );
    drawCompute(gl, draw, present(draw, values), stored);
  }

  /** A point draw per image the scatter stores into, and per array layer where its stores name one. */
  private drawScatter(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    values: PassValues,
    images: StoredImages
  ): void {
    const target = draw.target as ScatterTarget;
    target.images.forEach((name, index) => {
      const { target: stored, size, layer = 0, mip = 0 } = imageNamed(images, { kind: 'image', name });
      draw.dispatch!(invocationsOf(draw, groups));
      const atlas = { ...values, ...atlasOf(size, index, target.images.length) };
      const layers = target.isLayered ? stored.depth : 1;
      for (let drawn = 0; drawn < layers; drawn++)
        drawCompute(
          gl,
          draw,
          present(draw, { ...atlas, [COMPUTE_LAYER]: drawn }),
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
    if (!draw.dispatch) return { gl_NumWorkGroups: this.groups.set(...groups) };
    draw.dispatch(invocationsOf(draw, groups));
    return atlasOf(size);
  }

  dispose(): void {
    for (const pair of this.tiles.values()) pair.forEach((target) => target.dispose());
    this.tiles.clear();
    for (const { texture } of this.tables.values()) texture.dispose();
    this.tables.clear();
    for (const texture of this.entryTables.values()) texture.dispose();
    this.entryTables.clear();
    for (const target of this.writerTargets.values()) target.dispose();
    this.writerTargets.clear();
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
  return [columns, rows * target.layers!];
}

/** Each array's latest tile and each writer table, for each texture of the draw that reads one. */
function sharedValues(
  draw: ComputeDraw,
  current: ReadonlyMap<string, THREE.Texture>,
  tables: ReadonlyMap<string, { readonly texture: THREE.Texture }>
): PassValues {
  const values: Record<string, unknown> = {};
  for (const name of draw.textures.keys()) {
    const table = tables.get(name);
    if (table) values[name] = table.texture;
    const array = name.startsWith('compute_shared_') ? name.slice('compute_shared_'.length) : undefined;
    if (array !== undefined && sharedTextureName(array) === name)
      values[name] = current.get(array) ?? NO_TILE;
  }
  return values;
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

/** The values a draw reads: a pass binds only what its own statements read. */
function present(draw: ComputeDraw, values: PassValues): PassValues {
  return Object.fromEntries(
    Object.entries(values).filter(([name]) => draw.uniforms.has(name) || draw.textures.has(name))
  );
}
