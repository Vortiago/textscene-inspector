import * as THREE from 'three';
import { float, int, vec2, vec4, vertexIndex } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { BoundNodeMaterial } from '../../uniforms/boundMaterial.js';
import type { TranspiledUniform } from '../../uniforms/transpiledUniform.js';

const FULL_SCREEN_TRIANGLE = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);

// A program that reads no vertex attributes can replay a draw without rebinding the geometry.
function triangleCorner() {
  const index = int(vertexIndex);
  const x = float(index.bitAnd(1).shiftLeft(2)).sub(1);
  const y = float(index.bitAnd(2).shiftLeft(1)).sub(1);
  return vec2(x, y);
}

/**
 * The shadow atlas imports this at startup, so the shader compiler must stay separate.
 * @canonical Build a full-screen triangle for a replayable shader pass
 */
export function passMesh(
  colour: Node,
  parameters?: readonly TranspiledUniform[]
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(FULL_SCREEN_TRIANGLE, 3));
  const material = new BoundNodeMaterial(undefined, parameters);
  material.vertexNode = vec4(triangleCorner(), 0, 1) as unknown as Node;
  material.fragmentNode = colour;
  material.depthTest = false;
  material.depthWrite = false;
  const mesh = new THREE.Mesh(geometry, material as unknown as THREE.Material);
  mesh.frustumCulled = false;
  return mesh;
}
