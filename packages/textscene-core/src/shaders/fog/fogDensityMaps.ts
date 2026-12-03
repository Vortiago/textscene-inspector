import * as THREE from 'three';
import type { ComputeDraw } from '../template/compute/emitComputePass.js';
import { drawPassMesh } from '../template/compute/drawCompute.js';
import {
  computeBeforeName,
  COMPUTE_DISPATCH,
  COMPUTE_IMAGE_SIZE,
  COMPUTE_LAYERS_ACROSS,
} from '../template/compute/texelNames.js';
import { dispatchTiles, type AtlasTile } from './dispatchTiles.js';
import type { TranspiledFog } from './transpileFog.js';

type MemberValue = number | boolean | THREE.Vector2 | THREE.Vector3 | THREE.Matrix4;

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

/** Godot's `FogPushConstant` of one FogVolume (`fog.h:95`), by its member names. */
export interface FogVolumePush {
  readonly position: THREE.Vector3;
  readonly size: THREE.Vector3;
  /** The first froxel of the dispatch, rows counted from the top. */
  readonly corner: THREE.Vector3;
  readonly shape: number;
  /** World space to the volume's local space. */
  readonly transform: THREE.Matrix4;
}

/** One FogVolume's dispatch: its push constants and the froxels it covers from `corner`. */
export interface FogVolumeDispatch {
  readonly push: FogVolumePush;
  readonly kernel: THREE.Vector3;
}

/** The invocations of one axis of a group, as `local_size_x` of `volumetric_fog.glsl:13` sets it. */
const GROUP_SIZE = 4;

/** The three maps a frame's FogVolumes add into: lanes of an atlas of layers, in two targets kept equal. */
export class FogDensityMaps {
  private readonly current: THREE.WebGLRenderTarget;
  private readonly next: THREE.WebGLRenderTarget;
  private readonly tiles = new THREE.BufferGeometry();
  private readonly copied = new THREE.Box2();
  private readonly size = new THREE.Vector3();
  private readonly dispatch = new THREE.Vector3();
  private layersAcross = 1;

  constructor() {
    this.current = atlasTarget();
    this.next = atlasTarget();
  }

  /** The maps of the last frame, `density_only_map`, `emissive_only_map` and `light_only_map` in lanes. */
  get texture(): THREE.Texture {
    return this.current.texture;
  }

  /** The froxels of a layer, and the layers in an atlas row. */
  get layout(): { readonly size: THREE.Vector3; readonly layersAcross: number } {
    return { size: this.size, layersAcross: this.layersAcross };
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
    writeMembers(draw, 'scene_params', scene);
    writeMembers(draw, 'params', volume.push);
    const dispatch = roundedUpToGroups(this.dispatch.copy(volume.kernel));
    writeMember(draw, COMPUTE_DISPATCH, dispatch);
    writeMember(draw, COMPUTE_IMAGE_SIZE, this.size);
    writeMember(draw, COMPUTE_LAYERS_ACROSS, this.layersAcross);
    const tiles = dispatchTiles(this.size, this.layersAcross, volume.push.corner, dispatch);
    if (tiles.length === 0) return;
    draw.textures.get(computeBeforeName(0))!.value = this.current.texture;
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
    this.layersAcross = Math.ceil(Math.sqrt(size.z));
    const width = size.x * this.layersAcross;
    const height = size.y * Math.ceil(size.z / this.layersAcross);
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
  tiles.forEach(({ x, y, width: w, height: h }, index) => {
    const [left, right] = [(x / width) * 2 - 1, ((x + w) / width) * 2 - 1];
    const [bottom, top] = [(y / height) * 2 - 1, ((y + h) / height) * 2 - 1];
    positions.set(
      [left, bottom, 0, right, bottom, 0, right, top, 0, left, bottom, 0, right, top, 0, left, top, 0],
      index * VERTICES_PER_TILE * 3
    );
  });
}

/** The rectangle around `tiles`, written into `bounds`. */
function boundsOf(tiles: readonly AtlasTile[], bounds: THREE.Box2): THREE.Box2 {
  bounds.makeEmpty();
  for (const { x, y, width, height } of tiles) {
    bounds.expandByPoint(new THREE.Vector2(x, y));
    bounds.expandByPoint(new THREE.Vector2(x + width, y + height));
  }
  return bounds;
}

/** `compute_list_dispatch_threads` runs whole groups, so a kernel's edge invocations past it run too. */
function roundedUpToGroups(kernel: THREE.Vector3): THREE.Vector3 {
  return kernel.divideScalar(GROUP_SIZE).ceil().multiplyScalar(GROUP_SIZE);
}

function writeMembers(draw: ComputeDraw, block: string, members: object): void {
  for (const [name, value] of Object.entries(members))
    writeMember(draw, `${block}.${name}`, value as MemberValue);
}

/** Sets a uniform of `draw`; a member that no reachable statement reads has none. */
function writeMember(draw: ComputeDraw, name: string, value: MemberValue): void {
  const uniform = draw.uniforms.get(name) as { value: unknown } | undefined;
  if (uniform) uniform.value = value;
}

function clearTarget(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.clear(true, false, false);
  renderer.setRenderTarget(previous);
}

function atlasTarget(): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.UnsignedIntType,
    format: THREE.RGBAIntegerFormat,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  target.texture.internalFormat = 'RGBA32UI';
  return target;
}
