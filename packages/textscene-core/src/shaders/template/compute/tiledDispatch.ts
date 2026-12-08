import * as THREE from 'three';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { drawCompute, type PassValues } from './drawCompute.js';
import type { ComputeDraw } from './emitComputePass.js';
import { tileSize, type TileTarget } from './groupTiles.js';
import { COMPUTE_ATLAS_SIZE, computeOriginName, computeSizeName } from './scatterPasses.js';
import { sharedTextureName, type SharedArray } from './sharedArrays.js';

/** Where a dispatch stores its one image: a level and layer of a target, `size` texels of it. */
export interface StoredImage {
  readonly target: THREE.WebGLRenderTarget;
  readonly size: readonly [number, number];
  readonly layer?: number;
  readonly mip?: number;
}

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

/**
 * The draws of one compute stage whose shared arrays take a tile per group, run as Godot runs one dispatch:
 * each barrier phase fills the next version of its arrays, then the stage stores its image.
 * Owns two tile targets per array, sized for the last dispatch. Written only by `run`.
 */
export class TiledDispatch {
  private readonly tiles = new Map<string, [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]>();

  constructor(private readonly draws: readonly ComputeDraw[]) {}

  /** Runs the dispatch of `groups` with the template's inputs `values`, storing into `image`. */
  run(
    gl: THREE.WebGLRenderer,
    groups: readonly [number, number, number],
    values: PassValues,
    image: StoredImage
  ): void {
    // Each entry key of a phase draws its own pass into the same tile, so no draw may clear it.
    drawOffscreen(gl, () => this.runPhases(gl, groups, values, image));
  }

  private runPhases(
    gl: THREE.WebGLRenderer,
    groups: readonly [number, number, number],
    values: PassValues,
    image: StoredImage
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
      const shared = sharedValues(draw, current);
      if (target.kind === 'tile') {
        phase = target.phase;
        const tile = next.get(target.array.name) ?? this.nextTile(gl, target, groups, current, next);
        this.drawTile(gl, draw, groups, { ...values, ...shared }, tile);
      } else this.drawImage(gl, draw, groups, { ...values, ...shared }, image);
    }
  }

  /** The array's other target, holding the entries of its version before this phase. */
  private nextTile(
    gl: THREE.WebGLRenderer,
    { array }: TileTarget,
    groups: readonly [number, number, number],
    current: ReadonlyMap<string, THREE.Texture>,
    next: Map<string, THREE.WebGLRenderTarget>
  ): THREE.WebGLRenderTarget {
    const pair = this.pairFor(array, groups);
    const before = current.get(array.name);
    const tile = pair[0].texture === before ? pair[1] : pair[0];
    if (before) gl.copyTextureToTexture(before, tile.texture);
    next.set(array.name, tile);
    return tile;
  }

  private pairFor(array: SharedArray, [x, y, z]: readonly [number, number, number]) {
    const { width, height } = tileSize(array);
    const [columns, rows] = [x * width, y * z * height];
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
    draw.dispatch!(invocationsOf(draw, groups));
    drawCompute(gl, draw, present(draw, { ...values, ...atlasOf([tile.width, tile.height]) }), tile);
  }

  private drawImage(
    gl: THREE.WebGLRenderer,
    draw: ComputeDraw,
    groups: readonly [number, number, number],
    values: PassValues,
    { target, size, layer = 0, mip = 0 }: StoredImage
  ): void {
    if (draw.dispatch) draw.dispatch(invocationsOf(draw, groups));
    const placing = draw.dispatch ? atlasOf(size) : { gl_NumWorkGroups: new THREE.Vector3(...groups) };
    drawCompute(gl, draw, present(draw, { ...values, ...placing }), target, layer, mip);
  }

  dispose(): void {
    for (const pair of this.tiles.values()) pair.forEach((target) => target.dispose());
    this.tiles.clear();
  }
}

/** Each array's latest tile, for each texture of the draw that reads one. */
function sharedValues(draw: ComputeDraw, current: ReadonlyMap<string, THREE.Texture>): PassValues {
  const values: Record<string, unknown> = {};
  for (const name of draw.textures.keys()) {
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

/** A point pass of one image: the image is its whole atlas. */
function atlasOf([width, height]: readonly [number, number]): PassValues {
  const size = new THREE.Vector2(width, height);
  return {
    [COMPUTE_ATLAS_SIZE]: size,
    [computeOriginName(0)]: new THREE.Vector2(0, 0),
    [computeSizeName(0)]: size,
  };
}

/** The values a draw reads: a pass binds only what its own statements read. */
function present(draw: ComputeDraw, values: PassValues): PassValues {
  return Object.fromEntries(
    Object.entries(values).filter(([name]) => draw.uniforms.has(name) || draw.textures.has(name))
  );
}
