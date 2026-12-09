/**
 * Godot's blurred levels of a back buffer: each level the plain gaussian of the one before, over the
 * region halved (`texture_storage.cpp:4370-4400`).
 */

import * as THREE from 'three';
import { hasNodesHandler } from '../../shaders/pipeline/nodeObject';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { withMipLevels } from '../../shaders/pipeline/mipLevels';
import { drawBlurLevel, type LevelRegion } from '../../shaders/effects/gaussianBlur';
import { backBufferLevelCount } from '../../godot/rendering/textureStorage';
import { COPY_EFFECTS_GROUP_SIZE } from '../../godot/rendering/copyEffects';
import { mipSize } from '../../resources/processing/mipChain';

export const STORED_NEAREST = {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  depthBuffer: false,
  generateMipmaps: false,
} as const;

/** A level's rows, 32-bit, as Godot's shared cache is. */
const ROWS = { ...STORED_NEAREST, type: THREE.FloatType } as const;

/** The region of the next level: each side halves, rounded down, at least 1 (`texture_storage.cpp:4384-4386`). */
const halved = ({ x, y, width, height }: LevelRegion): LevelRegion => ({
  x: x >> 1,
  y: y >> 1,
  width: mipSize(width, 1),
  height: mipSize(height, 1),
});

/**
 * What a level's blur writes of `region` in a `width` by `height` level. Every thread of the last
 * group writes too, up to the level's edge (`copy.glsl:162`, `copy_effects.cpp:772`).
 */
const dispatchedRegion = (
  { x, y, width, height }: LevelRegion,
  levelWidth: number,
  levelHeight: number
): LevelRegion => ({
  x,
  y,
  width: Math.min(Math.ceil(width / COPY_EFFECTS_GROUP_SIZE) * COPY_EFFECTS_GROUP_SIZE, levelWidth - x),
  height: Math.min(Math.ceil(height / COPY_EFFECTS_GROUP_SIZE) * COPY_EFFECTS_GROUP_SIZE, levelHeight - y),
});

/** Gives `texture` the storage of `like`: a copy between the two needs the same internal format. */
export function storeLike(texture: THREE.Texture, like: THREE.Texture): void {
  Object.assign(texture, { type: like.type, colorSpace: like.colorSpace });
  texture.internalFormat = like.internalFormat;
}

/**
 * Sizes `target` to `width` by `height`, with a back buffer's levels and `like`'s storage. Allocating
 * again drops what the target held.
 * @perFrame
 */
export function fitWithLevels(
  target: THREE.WebGLRenderTarget,
  width: number,
  height: number,
  like: THREE.Texture
): void {
  const count = backBufferLevelCount(width, height);
  const { texture } = target;
  const isFitted =
    target.width === width &&
    target.height === height &&
    texture.type === like.type &&
    texture.internalFormat === like.internalFormat &&
    texture.mipmaps?.length === count;
  if (isFitted) return;
  target.dispose();
  storeLike(texture, like);
  withMipLevels(target, count).setSize(width, height);
}

/** Builds the blurred levels of a target that `fitWithLevels` fitted, through row targets it owns. */
export class BlurredLevels {
  private rows: THREE.WebGLRenderTarget[] = [];
  /** The level size the row targets were made for. */
  private readonly fittedTo = { width: 0, height: 0, levels: 0 };
  private gl!: THREE.WebGLRenderer;
  private target!: THREE.WebGLRenderTarget;
  private source!: THREE.Texture;
  private region!: LevelRegion;
  /** The region and storage the levels last blurred over, so a move clears what the old one wrote. */
  private readonly built = { x: 0, y: 0, width: 0, height: 0, texture: null as THREE.Texture | null };

  /**
   * `target`'s levels over `region` of level 0, the first blurred from `source`. Nothing while the
   * node passes load: no reader draws before them either.
   * @perFrame
   */
  build(
    gl: THREE.WebGLRenderer,
    target: THREE.WebGLRenderTarget,
    source: THREE.Texture,
    region: LevelRegion
  ): void {
    if (!hasNodesHandler(gl)) return;
    this.fit(target);
    this.gl = gl;
    this.target = target;
    this.source = source;
    this.region = region;
    drawOffscreen(gl, this.blurLevels);
  }

  /** @perFrame */
  private fit({ width, height, texture }: THREE.WebGLRenderTarget): void {
    const fitted = this.fittedTo;
    const levels = (texture.mipmaps?.length ?? 1) - 1;
    if (fitted.width === width && fitted.height === height && fitted.levels === levels) return;
    Object.assign(fitted, { width, height, levels });
    this.dispose();
    this.rows = levelTargets(levels, width, height, ROWS);
  }

  /** @perFrame */
  private readonly blurLevels = () => {
    this.clearMovedLevels();
    const { target, rows } = this;
    let region = this.region;
    let source = this.source;
    for (let index = 0; index < rows.length; index++) {
      region = halved(region);
      const level = rows[index]!;
      const written = dispatchedRegion(region, level.width, level.height);
      drawBlurLevel(this.gl, {
        source,
        sourceLevel: index,
        rows: level,
        dest: target,
        destLevel: index + 1,
        region: written,
      });
      source = target.texture;
    }
  };

  /**
   * Godot's levels outside the region stay as created, zero (`texture_storage.cpp:3671`). A region
   * that moves would leave its old blur there, so a panned frame differs from a fresh one.
   * @perFrame
   */
  private clearMovedLevels(): void {
    const { built, region, target, gl } = this;
    const isSame =
      built.texture === target.texture &&
      built.x === region.x &&
      built.y === region.y &&
      built.width === region.width &&
      built.height === region.height;
    if (isSame) return;
    built.x = region.x;
    built.y = region.y;
    built.width = region.width;
    built.height = region.height;
    built.texture = target.texture;
    gl.getClearColor(clearColor);
    const clearAlpha = gl.getClearAlpha();
    gl.setClearColor(TRANSPARENT, 0);
    for (let level = 1; level <= this.rows.length; level++) {
      gl.setRenderTarget(target, 0, level);
      gl.clear(true, false, false);
    }
    gl.setClearColor(clearColor, clearAlpha);
  }

  dispose(): void {
    for (let i = 0; i < this.rows.length; i++) this.rows[i]!.dispose();
  }
}

/** @notPerFrame made on a resize */
function levelTargets(
  count: number,
  width: number,
  height: number,
  options: THREE.RenderTargetOptions
): THREE.WebGLRenderTarget[] {
  return Array.from(
    { length: count },
    (_, index) => new THREE.WebGLRenderTarget(mipSize(width, index + 1), mipSize(height, index + 1), options)
  );
}

/** Scratch for the clear colour a level clear restores. */
const clearColor = new THREE.Color();
const TRANSPARENT = new THREE.Color(0, 0, 0);
