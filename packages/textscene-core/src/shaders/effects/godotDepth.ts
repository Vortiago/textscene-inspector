import type * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { DepthCopy } from '../template/compute/depthCopy.js';

const depthPassFor = perObject(
  () => new DepthCopy((depth) => vec4(depth as never, 0, 0, 1) as unknown as Node)
);

/** The frame's depth `depth`, in Godot's rows as the world draws them, into `target` as Godot stores it. */
export function drawGodotDepth(
  gl: THREE.WebGLRenderer,
  depth: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  depthPassFor(gl).draw(gl, depth, target);
}
