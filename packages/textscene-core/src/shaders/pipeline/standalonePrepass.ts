import type * as THREE from 'three';
import { drawPrepass, type PrepassDraw, type PrepassDrawOf } from './depthPrepass.js';
import { normalRoughnessDrawOf } from './normalRoughnessDraws.js';
import { NormalRoughnessPrepass } from './normalRoughnessPrepass.js';
import { visibleSurfaces, type Surface } from './opaqueSurfaces.js';
import { nextScenePass } from './scenePass.js';
import type { PrepassTimer } from './prepassView.js';

// A shader package host may add the back buffers alone, without installing a depth prepass.
export class StandalonePrepass {
  private readonly normals = new NormalRoughnessPrepass();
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
      this.normals.draw(renderer, camera, this.drawSample, timed, false);
    } finally {
      this.renderer = this.scene = this.surfaces = null;
    }
  }

  private readonly hasDraw = (material: THREE.Material) => this.drawOf(material) !== null;

  private drawOf(material: THREE.Material): PrepassDraw | null {
    return normalRoughnessDrawOf(material) ?? this.unset?.(material) ?? null;
  }

  private readonly drawSample = (camera: THREE.Camera) => {
    nextScenePass(this.renderer!);
    for (const surface of this.surfaces!) {
      drawPrepass(this.renderer!, this.scene!, camera, surface, this.drawOf(surface.material)!);
    }
  };

  releaseUnused(renderer: THREE.WebGLRenderer): void {
    this.normals.releaseUnused(renderer);
  }

  dispose(): void {
    this.normals.dispose();
  }
}
