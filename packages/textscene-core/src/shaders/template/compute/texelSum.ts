import * as THREE from 'three';
import { float, int, ivec2, screenCoordinate, select, textureLoad, uniform, vec4 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { readAsStored } from '../../language/readAsStored.js';
import { drawPassMesh } from './drawCompute.js';
import { passMesh } from './emitComputePass.js';

/** The side of the block of texels one texel of a reduction level sums. */
const BLOCK = 4;

/** A 32-bit float sums whole numbers exactly up to 2^24, as Godot's `uint` counter holds them. */
const SUM_TARGET = {
  type: THREE.FloatType,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  depthBuffer: false,
} as const;

/** The operations a tap takes from a TSL node: three's types tell scalars and vectors apart by builder. */
interface Operand extends Node {
  add(other: Operand): Operand;
}

const sumPassFor = perObject((_gl: THREE.WebGLRenderer) => {
  const sourceSize = uniform(new THREE.Vector2(1, 1));
  const source = textureLoad(new THREE.Texture(), ivec2(0, 0)) as unknown as TextureNode;
  readAsStored(source);
  const corner = ivec2(screenCoordinate).mul(BLOCK);
  const taps = Array.from({ length: BLOCK * BLOCK }, (_, index) => {
    const texel = corner.add(ivec2(index % BLOCK, Math.floor(index / BLOCK)));
    const isInside = texel.x.lessThan(int(sourceSize.x)).and(texel.y.lessThan(int(sourceSize.y)));
    return select(isInside, source.load(texel).x, float(0)) as unknown as Operand;
  });
  const total = taps.slice(1).reduce((sum, tap) => sum.add(tap), taps[0]!);
  return { mesh: passMesh(vec4(total as never, 0, 0, 1) as unknown as Node), sourceSize, source };
});

/** The levels that sum an image of invocations to one texel, each a texel per block of the one before. */
export class TexelSum {
  /** Written only by `fit`, at a new size. */
  private levels: THREE.WebGLRenderTarget[] = [];
  private width = 0;
  private height = 0;

  /** Refits the levels to an image `width` by `height` texels. */
  fit(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.dispose();
    this.width = width;
    this.height = height;
    let [levelWidth, levelHeight] = [width, height];
    do {
      levelWidth = Math.ceil(levelWidth / BLOCK);
      levelHeight = Math.ceil(levelHeight / BLOCK);
      this.levels.push(new THREE.WebGLRenderTarget(levelWidth, levelHeight, SUM_TARGET));
    } while (levelWidth > 1 || levelHeight > 1);
  }

  /**
   * The texture whose texel (0, 0) holds the sum of `image`'s red lane, as fitted.
   * @perFrame
   */
  sum(gl: THREE.WebGLRenderer, image: THREE.Texture): THREE.Texture {
    const pass = sumPassFor(gl);
    const built = pass.source.value;
    let source = image;
    pass.sourceSize.value.set(this.width, this.height);
    for (let index = 0; index < this.levels.length; index++) {
      const level = this.levels[index]!;
      pass.source.value = source;
      drawPassMesh(gl, pass.mesh, level);
      pass.sourceSize.value.set(level.width, level.height);
      source = level.texture;
    }
    pass.source.value = built;
    return source;
  }

  dispose(): void {
    for (let index = 0; index < this.levels.length; index++) this.levels[index]!.dispose();
    this.levels = [];
    this.width = 0;
    this.height = 0;
  }
}
