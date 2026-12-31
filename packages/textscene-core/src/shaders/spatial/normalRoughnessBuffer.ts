import * as THREE from 'three';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { copyTexels } from '../pipeline/copyTexels.js';
import { ClampedTwin } from './clampedTwin.js';
import type { LiveTexture } from '../uniforms/backBuffer.js';
import {
  ANISOTROPIC_SAMPLER,
  isSameSampler,
  PLAIN_SAMPLER,
  storedSamplerState,
  type StoredSampler,
} from './storedSampler.js';

const NORMAL_ROUGHNESS = {
  ...ANISOTROPIC_SAMPLER,
  type: THREE.UnsignedByteType,
  depthBuffer: false,
};

export class NormalRoughnessBuffer implements LiveTexture {
  // WebGLTextures.js:757
  private readonly filtered = withMipLevels(new THREE.WebGLRenderTarget(1, 1, NORMAL_ROUGHNESS), 1);
  private readonly twin = new ClampedTwin(this.filtered);
  private sampler: StoredSampler | null = null;
  private unwritten = false;
  texture: THREE.Texture | null = null;
  readonly clamped: { texture: THREE.Texture | null } = { texture: null };

  /**
   * Binds the prepass itself unless a different sampler needs a copy. Returns the source of that copy.
   * @perFrame
   */
  prepare(source: THREE.Texture | null, sampler: StoredSampler): THREE.Texture | null {
    if (!source || isSameSampler(sampler, PLAIN_SAMPLER)) {
      this.release();
      this.texture = this.clamped.texture = source;
      return null;
    }
    const { width, height } = source.image as { width: number; height: number };
    this.fit(width, height, sampler, false);
    return source;
  }

  /**
   * The prepass is off. Keep storage for textureSize, without copying any previous frame's texels.
   * @perFrame
   */
  reserve(renderer: THREE.WebGLRenderer, width: number, height: number, sampler: StoredSampler): void {
    this.fit(width, height, sampler, true);
    drawOffscreen(renderer, this.allocate, renderer);
  }

  private readonly allocate = (renderer: THREE.WebGLRenderer) => {
    renderer.initRenderTarget(this.filtered);
    this.twin.reserve(renderer);
  };

  /** @perFrame */
  copy(renderer: THREE.WebGLRenderer, source: THREE.Texture): void {
    copyTexels(renderer, source, this.filtered);
    this.twin.copy(renderer, source);
  }

  /** @perFrame */
  private fit(width: number, height: number, sampler: StoredSampler, unwritten: boolean): void {
    if (this.unwritten !== unwritten) this.release();
    this.unwritten = unwritten;
    if (!this.sampler || !isSameSampler(this.sampler, sampler)) {
      if (this.sampler) this.filtered.dispose();
      this.sampler = sampler;
      Object.assign(this.filtered.texture, storedSamplerState(sampler));
    }
    this.filtered.setSize(width, height);
    this.twin.fit(sampler);
    this.texture = this.filtered.texture;
    this.clamped.texture = this.twin.texture;
  }

  /** @perFrame */
  release(): void {
    this.texture = this.clamped.texture = null;
    if (!this.sampler) return;
    this.sampler = null;
    this.unwritten = false;
    this.twin.release();
    this.filtered.dispose();
  }
}
