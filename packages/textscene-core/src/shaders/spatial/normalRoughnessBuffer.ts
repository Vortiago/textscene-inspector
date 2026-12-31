import * as THREE from 'three';
import { clearToZero } from '../pipeline/clearToZero.js';
import { filledBestFitNormals } from './bestFitNormals.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { nextScenePass } from '../pipeline/scenePass.js';
import { drawPrepass, type PrepassDraw, type PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { ClampedTwin } from './clampedTwin.js';
import {
  ANISOTROPIC_SAMPLER,
  isSameSampler,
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
  readonly clamped = new ClampedTwin(this.target);
  private sampler = PLAIN_SAMPLER;

  constructor(private readonly unset: PrepassDrawOf = () => null) {}

  private drawOf(material: THREE.Material): PrepassDraw | null {
    return normalRoughnessDrawOf(material) ?? this.unset(material);
  }

  /** Sizes the buffer, freeing its storage for a new sampler, which three sets as it makes the target. */
  fit(width: number, height: number, sampler: StoredSampler): void {
    if (!isSameSampler(this.sampler, sampler)) {
      this.sampler = sampler;
      this.target.dispose();
      Object.assign(this.target.texture, storedSamplerState(sampler));
    }
    this.target.setSize(width, height);
    this.clamped.fit(sampler);
  }

  /** Draws the surfaces `camera` sees, over a clear to zero (render_forward_clustered.cpp:1916). */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const surfaces = visibleSurfaces(scene, camera, (material) => this.drawOf(material) !== null);
    filledBestFitNormals(renderer);
    drawOffscreen(renderer, () => {
      renderer.setRenderTarget(this.target);
      clearToZero(renderer);
      nextScenePass(renderer);
      for (const surface of surfaces)
        drawPrepass(renderer, scene, camera, surface, this.drawOf(surface.material)!);
      this.clamped.copy(renderer);
    });
  }

  dispose(): void {
    this.target.dispose();
    this.clamped.dispose();
  }
}
