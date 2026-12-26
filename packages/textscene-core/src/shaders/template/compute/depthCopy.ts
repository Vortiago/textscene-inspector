import * as THREE from 'three';
import { int, ivec2, screenCoordinate, screenSize, textureLoad } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { readAsStored } from '../../language/readAsStored.js';
import { passMesh } from './emitComputePass.js';
import { drawPassMesh } from './drawCompute.js';

/** One depth texel per output texel, in the same row. The encoder takes Godot's reversed depth. */
export class DepthCopy {
  private readonly source: TextureNode & { value: THREE.Texture };
  private readonly mesh: THREE.Mesh;

  constructor(encode: (godotDepth: Node) => Node) {
    // Three flips the coordinate by the screen's size (r187 ScreenNode.js:160), so this is WebGL's row.
    const row = int(screenSize.y.sub(screenCoordinate.y));
    const read = textureLoad(new THREE.DepthTexture(1, 1), ivec2(int(screenCoordinate.x), row));
    readAsStored(read);
    this.source = read as unknown as TextureNode & { value: THREE.Texture };
    // Three's depth runs from 0 at the near plane, Godot's from 1 (Projection::set_depth_correction).
    this.mesh = passMesh(encode(read.x.oneMinus() as unknown as Node));
  }

  /** @perFrame */
  draw(gl: THREE.WebGLRenderer, depth: THREE.Texture, target: THREE.WebGLRenderTarget): void {
    const placeholder = this.source.value;
    this.source.value = depth;
    try {
      drawPassMesh(gl, this.mesh, target);
    } finally {
      this.source.value = placeholder;
    }
  }
}
