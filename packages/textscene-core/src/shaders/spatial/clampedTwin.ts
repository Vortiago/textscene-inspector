import * as THREE from 'three';
import { copyTexels, type CopyPlace } from '../pipeline/copyTexels.js';
import type { LiveTexture } from '../uniforms/backBuffer.js';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { needsClampedTwin, type StoredSampler } from './storedSampler.js';

/** A buffer's copy for its clamped anisotropic reads, with storage only while a frame needs one. */
export class ClampedTwin implements LiveTexture {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private isWanted = false;

  constructor(private readonly buffer: THREE.WebGLRenderTarget) {}

  /** What a clamped read binds: the twin while the frame copies one, else the buffer. */
  get texture(): THREE.Texture {
    return this.isWanted ? this.target.texture : this.buffer.texture;
  }

  /** Fits the twin to the buffer, after the buffer's own fit: its texture and size, clamped. */
  fit(sampler: StoredSampler): void {
    const isWanted = needsClampedTwin(sampler);
    if (isWanted === this.isWanted && (!isWanted || this.matchesBuffer())) return;
    this.isWanted = isWanted;
    this.target.dispose();
    if (!isWanted) return;
    const { format, type, colorSpace, minFilter, magFilter, anisotropy, mipmaps } = this.buffer.texture;
    Object.assign(this.target.texture, { format, type, colorSpace, minFilter, magFilter, anisotropy });
    Object.assign(this.target.texture, {
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
    withMipLevels(this.target, mipmaps.length).setSize(this.buffer.width, this.buffer.height);
  }

  private matchesBuffer(): boolean {
    const { target, buffer } = this;
    return (
      target.width === buffer.width &&
      target.height === buffer.height &&
      target.texture.format === buffer.texture.format &&
      target.texture.type === buffer.texture.type &&
      target.texture.colorSpace === buffer.texture.colorSpace &&
      target.texture.minFilter === buffer.texture.minFilter &&
      target.texture.magFilter === buffer.texture.magFilter &&
      target.texture.anisotropy === buffer.texture.anisotropy &&
      target.texture.mipmaps.length === buffer.texture.mipmaps.length
    );
  }

  /** Copies `source`, the buffer's level 0 when left out, into the twin while the frame needs one. */
  copy(renderer: THREE.WebGLRenderer, source: THREE.Texture = this.buffer.texture, place?: CopyPlace): void {
    if (this.isWanted) copyTexels(renderer, source, this.target, place);
  }

  dispose(): void {
    this.target.dispose();
  }
}
