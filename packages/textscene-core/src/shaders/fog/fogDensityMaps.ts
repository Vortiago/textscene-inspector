import * as THREE from 'three';
import {
  drawPassMesh,
  setBlockMembers,
  setPassUniform,
  wordTarget,
} from '../template/compute/drawCompute.js';
import {
  COMPUTE_BEFORE,
  COMPUTE_DISPATCH,
  COMPUTE_IMAGE_SIZE,
  COMPUTE_LAYERS_ACROSS,
} from '../template/compute/texelNames.js';
import { clearToZero } from '../pipeline/clearToZero.js';
import { dispatchTiles, type AtlasTile } from './dispatchTiles.js';
import type { TranspiledFog } from './transpileFog.js';

/** Godot's `VolumeUBO` of one frame (`fog.h:108`), by its member names. */
export interface FogSceneParams {
  readonly fog_frustum_size_begin: THREE.Vector2;
  readonly fog_frustum_size_end: THREE.Vector2;
  readonly fog_frustum_end: number;
  readonly z_near: number;
  readonly z_far: number;
  readonly time: number;
  readonly fog_volume_size: THREE.Vector3;
  readonly use_temporal_reprojection: boolean;
  readonly temporal_frame: number;
  readonly detail_spread: number;
  readonly temporal_blend: number;
  readonly to_prev_view: THREE.Matrix4;
  /** The camera's world transform. */
  readonly transform: THREE.Matrix4;
}

/** The `VolumeUBO` a view writes each frame. */
export type HeldFogSceneParams = { -readonly [Field in keyof FogSceneParams]: FogSceneParams[Field] };

/** A `VolumeUBO` for a view to write each frame. */
export function fogSceneParams(): HeldFogSceneParams {
  return {
    fog_frustum_size_begin: new THREE.Vector2(),
    fog_frustum_size_end: new THREE.Vector2(),
    fog_frustum_end: 0,
    z_near: 0,
    z_far: 0,
    time: 0,
    fog_volume_size: new THREE.Vector3(),
    use_temporal_reprojection: false,
    temporal_frame: 0,
    detail_spread: 1,
    temporal_blend: 0,
    to_prev_view: new THREE.Matrix4(),
    transform: new THREE.Matrix4(),
  };
}

/** Godot's `FogPushConstant` of one FogVolume (`fog.h:95`), by its member names. */
export interface FogVolumePush {
  readonly position: THREE.Vector3;
  readonly size: THREE.Vector3;
  /** The first froxel of the dispatch, rows counted from the top. */
  readonly corner: THREE.Vector3;
  shape: number;
  /** World space to the volume's local space. */
  readonly transform: THREE.Matrix4;
}

/** One FogVolume's dispatch: its push constants and the froxels it covers from `corner`. */
export interface FogVolumeDispatch {
  readonly push: FogVolumePush;
  readonly kernel: THREE.Vector3;
}

/** The three maps a frame's FogVolumes add into: lanes of an atlas of layers, in two targets kept equal. */
export class FogDensityMaps {
  private readonly current: THREE.WebGLRenderTarget;
  private readonly next: THREE.WebGLRenderTarget;
  private readonly tiles = new THREE.BufferGeometry();
  private readonly copied = new THREE.Box2();
  private readonly size = new THREE.Vector3();
  private readonly dispatch = new THREE.Vector3();
  /** Written only by `resize`. */
  private across = 1;

  constructor() {
    this.current = wordTarget(1, 1);
    this.next = wordTarget(1, 1);
  }

  /** The maps of the last frame, `density_only_map`, `emissive_only_map` and `light_only_map` in lanes. */
  get texture(): THREE.Texture {
    return this.current.texture;
  }

  /** The layers in an atlas row. */
  get layersAcross(): number {
    return this.across;
  }

  /** Empties the maps for a frame over a grid of `size` froxels. */
  begin(renderer: THREE.WebGLRenderer, size: THREE.Vector3): void {
    this.resize(size);
    clearTarget(renderer, this.current);
    clearTarget(renderer, this.next);
  }

  /** Adds `fog` run over `volume`'s froxels into the maps. */
  add(
    renderer: THREE.WebGLRenderer,
    fog: TranspiledFog,
    scene: FogSceneParams,
    volume: FogVolumeDispatch
  ): void {
    const { draw } = fog;
    setBlockMembers(draw, 'scene_params', scene);
    setBlockMembers(draw, 'params', volume.push);
    const dispatch = roundedUpToGroups(this.dispatch.copy(volume.kernel), fog.groupSize);
    setPassUniform(draw, COMPUTE_DISPATCH, dispatch);
    setPassUniform(draw, COMPUTE_IMAGE_SIZE, this.size);
    setPassUniform(draw, COMPUTE_LAYERS_ACROSS, this.across);
    const tiles = dispatchTiles(this.size, this.across, volume.push.corner, dispatch);
    if (tiles.length === 0) return;
    draw.textures.get(COMPUTE_BEFORE)!.value = this.current.texture;
    this.drawTiles(renderer, draw.mesh, tiles);
    renderer.copyTextureToTexture(
      this.next.texture,
      this.current.texture,
      boundsOf(tiles, this.copied),
      this.copied.min
    );
  }

  /** Draws `mesh` into `next` over `tiles` alone, as Godot runs a volume's dispatch over its own froxels. */
  private drawTiles(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh, tiles: readonly AtlasTile[]): void {
    this.writeTiles(tiles);
    const whole = mesh.geometry;
    mesh.geometry = this.tiles;
    try {
      drawPassMesh(renderer, mesh, this.next);
    } finally {
      mesh.geometry = whole;
    }
  }

  /** Writes `tiles` into the tile geometry, whose buffer grows to the most tiles it has held. */
  private writeTiles(tiles: readonly AtlasTile[]): void {
    const vertices = tiles.length * VERTICES_PER_TILE;
    let position = this.tiles.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!position || position.count < vertices) {
      position = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
      this.tiles.setAttribute('position', position);
    }
    writeTileQuads(position.array as Float32Array, tiles, this.next.width, this.next.height);
    position.needsUpdate = true;
    this.tiles.setDrawRange(0, vertices);
  }

  dispose(): void {
    this.current.dispose();
    this.next.dispose();
    this.tiles.dispose();
  }

  private resize(size: THREE.Vector3): void {
    if (this.size.equals(size)) return;
    this.size.copy(size);
    this.across = Math.ceil(Math.sqrt(size.z));
    const width = size.x * this.across;
    const height = size.y * Math.ceil(size.z / this.across);
    this.current.setSize(width, height);
    this.next.setSize(width, height);
  }
}

/** Two triangles a tile. */
const VERTICES_PER_TILE = 6;

/** Writes two triangles a tile into `positions`, in clip space over a `width` by `height` target. */
function writeTileQuads(
  positions: Float32Array,
  tiles: readonly AtlasTile[],
  width: number,
  height: number
): void {
  let at = 0;
  const corner = (x: number, y: number) => {
    positions[at++] = (x / width) * 2 - 1;
    positions[at++] = (y / height) * 2 - 1;
    positions[at++] = 0;
  };
  for (const tile of tiles) {
    const right = tile.x + tile.width;
    const top = tile.y + tile.height;
    corner(tile.x, tile.y);
    corner(right, tile.y);
    corner(right, top);
    corner(tile.x, tile.y);
    corner(right, top);
    corner(tile.x, top);
  }
}

/** The rectangle around `tiles`, written into `bounds`. */
function boundsOf(tiles: readonly AtlasTile[], bounds: THREE.Box2): THREE.Box2 {
  bounds.makeEmpty();
  for (const { x, y, width, height } of tiles) {
    bounds.min.set(Math.min(bounds.min.x, x), Math.min(bounds.min.y, y));
    bounds.max.set(Math.max(bounds.max.x, x + width), Math.max(bounds.max.y, y + height));
  }
  return bounds;
}

/**
 * `compute_list_dispatch_threads` runs whole groups, so a kernel's edge invocations past it run too.
 * @perFrame
 */
function roundedUpToGroups(kernel: THREE.Vector3, groups: readonly number[]): THREE.Vector3 {
  const x = groups[0]!;
  const y = groups[1]!;
  const z = groups[2]!;
  return kernel.set(Math.ceil(kernel.x / x) * x, Math.ceil(kernel.y / y) * y, Math.ceil(kernel.z / z) * z);
}

function clearTarget(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    // Not the project's clear colour: the light pass reads any value left in a map as fog.
    clearToZero(renderer);
  } finally {
    renderer.setRenderTarget(previous);
  }
}
