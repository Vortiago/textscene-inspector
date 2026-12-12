import * as THREE from 'three';
import { int, ivec2, screenCoordinate, screenSize, textureLoad, vec4 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { readAsStored } from '../language/readAsStored.js';
import { passMesh } from '../template/compute/emitComputePass.js';
import { drawPassMesh } from '../template/compute/drawCompute.js';

const depthPassFor = perObject(() => {
  // Three flips the coordinate by the screen's size (r187 `ScreenNode.js:160`), so this is WebGL's row.
  const row = int(screenSize.y.sub(screenCoordinate.y));
  const read = textureLoad(new THREE.DepthTexture(1, 1), ivec2(int(screenCoordinate.x), row));
  readAsStored(read);
  // three's depth runs from 0 at the near plane, Godot's from 1 (`Projection::set_depth_correction`).
  const mesh = passMesh(vec4(read.x.oneMinus(), 0, 0, 1) as unknown as Node);
  return { mesh, source: read as unknown as TextureNode & { value: THREE.Texture } };
});

/** The frame's depth `depth`, in Godot's rows as the world draws them, into `target` as Godot stores it. */
export function drawGodotDepth(
  gl: THREE.WebGLRenderer,
  depth: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  const pass = depthPassFor(gl);
  const placeholder = pass.source.value;
  pass.source.value = depth;
  try {
    drawPassMesh(gl, pass.mesh, target);
  } finally {
    pass.source.value = placeholder;
  }
}
