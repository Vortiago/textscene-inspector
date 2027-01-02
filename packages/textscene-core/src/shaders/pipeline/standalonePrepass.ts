import type * as THREE from 'three';
import { drawPrepass, type PrepassDraw, type PrepassDrawOf } from './depthPrepass.js';
import { normalRoughnessDrawOf } from './normalRoughnessDraws.js';
import { NormalRoughnessPrepass } from './normalRoughnessPrepass.js';
import { visibleSurfaces, type Surface } from './opaqueSurfaces.js';
import { nextScenePass } from './scenePass.js';
import type { PrepassTimer } from './prepassView.js';

// A shader package host may add the back buffers alone, without installing a depth prepass.
export class StandalonePrepass {
  // The host has already drawn the world depth.
  private readonly normals = new NormalRoughnessPrepass(() => null);
  /** Selected once in the visible walk, including a host callback that can change during a draw. */
  private readonly draws = new Map<THREE.Material, PrepassDraw | null>();
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private surfaces: readonly Surface[] | null = null;

  constructor(private readonly unset?: PrepassDrawOf) {}

  /** @perFrame */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, timed: PrepassTimer): void {
    this.renderer = renderer;
    this.scene = scene;
    try {
      this.surfaces = visibleSurfaces(scene, camera, this.hasDraw);
      this.normals.draw(renderer, camera, this.drawSample, timed);
    } finally {
      this.draws.clear();
      this.renderer = this.scene = this.surfaces = null;
    }
  }

  private readonly hasDraw = (material: THREE.Material) => {
    if (!this.draws.has(material))
      this.draws.set(material, normalRoughnessDrawOf(material) ?? this.unset?.(material) ?? null);
    return this.draws.get(material) !== null;
  };

  private readonly drawSample = (camera: THREE.Camera) => {
    nextScenePass(this.renderer!);
    for (const surface of this.surfaces!) {
      drawPrepass(this.renderer!, this.scene!, camera, surface, this.draws.get(surface.material)!);
    }
  };

  releaseUnused(renderer: THREE.WebGLRenderer): void {
    this.normals.releaseUnused(renderer);
  }

  dispose(): void {
    this.normals.dispose();
  }
}
