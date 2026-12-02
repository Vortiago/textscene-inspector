import * as THREE from 'three';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { drawPrepass, type PrepassDraw, type PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';

/** Godot's R8G8B8A8_UNORM normal and roughness, over a depth of its own. */
const NORMAL_ROUGHNESS = {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  type: THREE.UnsignedByteType,
  depthBuffer: true,
};

/** The normal-roughness prepass over a depth of its own, as a node material draws to one target. */
export class NormalRoughnessBuffer {
  readonly target = new THREE.WebGLRenderTarget(1, 1, NORMAL_ROUGHNESS);

  constructor(private readonly unset: PrepassDrawOf = () => null) {}

  private drawOf(material: THREE.Material): PrepassDraw | null {
    return normalRoughnessDrawOf(material) ?? this.unset(material);
  }

  /** Draws the surfaces `camera` sees, over a clear to zero (render_forward_clustered.cpp:1916). */
  draw(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ): void {
    this.target.setSize(width, height);
    const surfaces = visibleSurfaces(scene, camera, (material) => this.drawOf(material) !== null);
    drawOffscreen(renderer, () => {
      renderer.setRenderTarget(this.target);
      clearToZero(renderer);
      for (const surface of surfaces)
        drawPrepass(renderer, scene, camera, surface, this.drawOf(surface.material)!);
    });
  }

  dispose(): void {
    this.target.dispose();
  }
}

function clearToZero(renderer: THREE.WebGLRenderer): void {
  const colour = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);
  renderer.setClearColor(colour, alpha);
}
