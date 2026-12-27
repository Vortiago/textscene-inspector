import * as THREE from 'three';
import { float, int, vec2, vec4, vertexIndex } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { BoundNodeMaterial } from '../../uniforms/boundMaterial.js';
import type { ProgramSamplers } from '../../uniforms/programKey.js';

const FULL_SCREEN_TRIANGLE = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);

// A program that reads no vertex attributes can replay a draw without rebinding the geometry.
function triangleCorner() {
  const index = int(vertexIndex);
  const x = float(index.bitAnd(1).shiftLeft(2)).sub(1);
  const y = float(index.bitAnd(2).shiftLeft(1)).sub(1);
  return vec2(x, y);
}

function passMaterial(vertex: Node, fragment: Node, parameters?: readonly ProgramSamplers[]): THREE.Material {
  const material = new BoundNodeMaterial(undefined, parameters);
  material.vertexNode = vertex;
  material.fragmentNode = fragment;
  material.depthTest = false;
  material.depthWrite = false;
  return material as unknown as THREE.Material;
}

/**
 * The shadow atlas imports this at startup, so the shader compiler must stay separate.
 * @canonical Build a full-screen triangle for a replayable shader pass
 */
export function passMesh(
  colour: Node,
  parameters?: readonly ProgramSamplers[]
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(FULL_SCREEN_TRIANGLE, 3));
  const vertex = vec4(triangleCorner(), 0, 1) as unknown as Node;
  const mesh = new THREE.Mesh(geometry, passMaterial(vertex, colour, parameters));
  mesh.frustumCulled = false;
  return mesh;
}

/** The vertex shader places each point from its id, so no buffer grows with the dispatch. */
export function passPoints(
  place: Node,
  value: Node,
  parameters?: readonly ProgramSamplers[]
): THREE.Points<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  // An explicit bound keeps three from scanning the dispatch for positions.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const points = new THREE.Points(geometry, passMaterial(place, value, parameters));
  points.frustumCulled = false;
  return points;
}
