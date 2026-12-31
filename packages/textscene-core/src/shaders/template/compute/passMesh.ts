import * as THREE from 'three';
import { float, int, select, vec2, vec4, vertexIndex } from 'three/tsl';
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

function triangle(material: THREE.Material): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(FULL_SCREEN_TRIANGLE, 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * The shadow atlas imports this at startup, so the shader compiler must stay separate.
 * @canonical Build a full-screen triangle for a replayable shader pass
 */
export function passMesh(
  colour: Node,
  parameters?: readonly ProgramSamplers[]
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const vertex = vec4(triangleCorner(), 0, 1) as unknown as Node;
  return triangle(passMaterial(vertex, colour, parameters));
}

/** Vertex 1 lies at x = 3. The rasteriser interpolates depth at each sample, including the second draw. */
export function depthRampMesh(
  leftZ: number,
  rightZ: number
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const z = select(int(vertexIndex).equal(1), float(rightZ), float(leftZ));
  const vertex = vec4(triangleCorner(), z, 1) as unknown as Node;
  const material = passMaterial(vertex, vec4(0) as unknown as Node);
  material.depthTest = true;
  material.depthWrite = true;
  material.depthFunc = THREE.AlwaysDepth;
  return triangle(material);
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
