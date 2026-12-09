import * as THREE from 'three';
import { clearToZero } from '../pipeline/clearToZero.js';
import { filledBestFitNormals } from './bestFitNormals.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { drawPrepass, type PrepassDraw, type PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { copyTexels } from '../pipeline/copyTexels.js';
import {
  ANISOTROPIC_SAMPLER,
  clampedSamplerState,
  isSameSampler,
  needsClampedTwin,
  PLAIN_SAMPLER,
  storedSamplerState,
  type StoredSampler,
} from './storedSampler.js';

/** Godot's R8G8B8A8_UNORM normal and roughness, over a depth of its own. */
const NORMAL_ROUGHNESS = {
  // One level, as three gives anisotropy only to a mipmap filter (r187 `WebGLTextures.js:757`).
  ...ANISOTROPIC_SAMPLER,
  type: THREE.UnsignedByteType,
  depthBuffer: true,
};

/** The normal-roughness prepass over a depth of its own, as a node material draws to one target. */
export class NormalRoughnessBuffer {
  readonly target = withMipLevels(new THREE.WebGLRenderTarget(1, 1, NORMAL_ROUGHNESS), 1);
  /** The buffer for its clamped anisotropic reads, a copy while the frame also repeats it. */
  readonly clamped = withMipLevels(
    new THREE.WebGLRenderTarget(1, 1, { ...NORMAL_ROUGHNESS, depthBuffer: false }),
    1
  );
  private sampler = PLAIN_SAMPLER;

  constructor(private readonly unset: PrepassDrawOf = () => null) {}

  private drawOf(material: THREE.Material): PrepassDraw | null {
    return normalRoughnessDrawOf(material) ?? this.unset(material);
  }

  /** The texture a clamped anisotropic read binds: the twin while the frame copies one. */
  get clampedTexture(): THREE.Texture {
    return needsClampedTwin(this.sampler) ? this.clamped.texture : this.target.texture;
  }

  /** Sizes the buffer, freeing its storage for a new sampler, which three sets as it makes the target. */
  fit(width: number, height: number, sampler: StoredSampler): void {
    if (!isSameSampler(this.sampler, sampler)) {
      this.sampler = sampler;
      this.target.dispose();
      Object.assign(this.target.texture, storedSamplerState(sampler));
      this.clamped.dispose();
      Object.assign(this.clamped.texture, clampedSamplerState(sampler));
    }
    this.target.setSize(width, height);
    if (needsClampedTwin(sampler)) this.clamped.setSize(width, height);
  }

  /** Draws the surfaces `camera` sees, over a clear to zero (render_forward_clustered.cpp:1916). */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const surfaces = visibleSurfaces(scene, camera, (material) => this.drawOf(material) !== null);
    filledBestFitNormals(renderer);
    drawOffscreen(renderer, () => {
      renderer.setRenderTarget(this.target);
      clearToZero(renderer);
      for (const surface of surfaces)
        drawPrepass(renderer, scene, camera, surface, this.drawOf(surface.material)!);
      if (needsClampedTwin(this.sampler)) copyTexels(renderer, this.target.texture, this.clamped);
    });
  }

  dispose(): void {
    this.target.dispose();
    this.clamped.dispose();
  }
}
