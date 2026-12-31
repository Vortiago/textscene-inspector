/**
 * The GLSL three generates for a fragment node, built with no GL context: the seam a unit test of a
 * ported Godot function reads. `WebGPURenderer` makes its WebGL 2 backend and that backend's node
 * builder before any context exists, so the kit fills only the two tables the builder asks for.
 * The package entry does not export it.
 */

import * as THREE from 'three';
import { Compatibility, NodeFrame, NodeMaterial, TextureNode, WebGPURenderer, type Node } from 'three/webgpu';

/** The members of a node builder that three's types leave out. */
interface ProgramBuilder {
  object: THREE.Object3D;
  scene: THREE.Scene;
  material: THREE.Material;
  camera: THREE.Camera;
  build(): void;
  fragmentShader: string | null;
  vertexShader: string | null;
  updateNodes: readonly Node[];
  uniforms: Record<'vertex' | 'fragment', readonly { name: string; node: Node }[]>;
}

/** What three's types leave out of a backend that has not started. */
interface UnstartedBackend {
  extensions: { has: (name: string) => boolean };
  capabilities: { getUniformBufferLimit: () => number };
  createNodeBuilder: (object: THREE.Object3D, renderer: WebGPURenderer) => ProgramBuilder;
}

/** WebGL 2's lowest count of uniform buffers in a stage, which no generated program may pass. */
const MIN_UNIFORM_BUFFERS = 12;

/** A renderer whose backend has not started, which builds programs with no GL context. */
function unstartedRenderer(): WebGPURenderer {
  const renderer = new WebGPURenderer({ forceWebGL: true, canvas: document.createElement('canvas') });
  const backend = renderer.backend as unknown as UnstartedBackend;
  backend.extensions = { has: () => false };
  // The WebGLRenderer a node material draws with answers its extensions too (`backBuffer.ts`).
  (renderer as unknown as Pick<UnstartedBackend, 'extensions'>).extensions = backend.extensions;
  backend.capabilities = { getUniformBufferLimit: () => MIN_UNIFORM_BUFFERS };
  // A renderer that has not started holds null here, and the builder shares groups unless it is undefined.
  (renderer as unknown as { _bindings: undefined })._bindings = undefined;
  // The answer of the nodes handler a `WebGLRenderer` draws with (r187 `WebGLNodesHandler.js:247-255`).
  renderer.hasCompatibility = (name: string) => name === Compatibility.TEXTURE_COMPARE;
  return renderer;
}

/** The program three builds for `material` on `renderer`'s backend, with no GL context. */
export function builtProgram(
  material: THREE.Material,
  renderer = unstartedRenderer(),
  geometry: THREE.BufferGeometry = new THREE.PlaneGeometry()
): ProgramBuilder {
  const backend = renderer.backend as unknown as UnstartedBackend;
  const builder = backend.createNodeBuilder(new THREE.Mesh(geometry, material), renderer);
  builder.scene = new THREE.Scene();
  builder.material = material;
  builder.camera = new THREE.PerspectiveCamera();
  builder.build();
  return builder;
}

function fragmentMaterial(fragmentNode: Node): NodeMaterial {
  const material = new NodeMaterial();
  material.fragmentNode = fragmentNode;
  return material;
}

/** The fragment shader of a material whose output is `fragmentNode`. */
export function generatedFragmentShader(fragmentNode: Node): string {
  return builtProgram(fragmentMaterial(fragmentNode)).fragmentShader ?? '';
}

/** Run the updates of the same material that built the read (WebGLNodesHandler.js:594-602). */
export function disposalsOnRebind(fragment: Node, sampler: TextureNode, replacement: THREE.Texture): number {
  const material = fragmentMaterial(fragment);
  const renderer = unstartedRenderer();
  const { updateNodes, camera, object, scene } = builtProgram(material, renderer);
  let disposals = 0;
  material.addEventListener('dispose', () => disposals++);
  sampler.value = replacement;
  const frame = new NodeFrame();
  Object.assign(frame, { renderer, material, camera, object, scene });
  frame.update();
  frame.renderId++;
  for (const node of updateNodes) frame.updateNode(node);
  return disposals;
}

/** Match each actual sample to the node three bound, even when two uniforms share a default texture. */
export function sampledTextures(
  material: THREE.Material,
  stage: 'vertex' | 'fragment',
  operation: 'texture' | 'texelFetch' = 'texture',
  geometry?: THREE.BufferGeometry
): TextureNode[] {
  const builder = builtProgram(material, undefined, geometry);
  const glsl = builder[`${stage}Shader`] ?? '';
  const pattern =
    operation === 'texelFetch' ? /\btexelFetch\s*\(\s*(\w+)\s*,/g : /\btexture(?:Lod)?\s*\(\s*(\w+)\s*,/g;
  const reads = new Set([...glsl.matchAll(pattern)].map((m) => m[1]));
  return builder.uniforms[stage].flatMap(({ name, node }) =>
    reads.has(name) && node instanceof TextureNode ? [node.getBase()] : []
  );
}

/** The textures sampled to produce a fragment's output. */
export function fragmentSamples(fragmentNode: Node): TextureNode[] {
  return sampledTextures(fragmentMaterial(fragmentNode), 'fragment');
}

/** The vertex shader of a material whose vertex position is `positionNode`. */
export function generatedVertexShader(positionNode: Node): string {
  return generatedProgram({ positionNode }).vertex;
}

/** Both stages of a material whose vertex position and output are the nodes given. */
export function generatedProgram(nodes: { positionNode?: Node; fragmentNode?: Node }): {
  vertex: string;
  fragment: string;
} {
  const material = new NodeMaterial();
  Object.assign(material, nodes);
  return generatedMaterialProgram(material);
}

/** Both stages three generates for `material`, a transpiled material among them. */
export function generatedMaterialProgram(material: THREE.Material): { vertex: string; fragment: string } {
  return oneBackendBuilds()(material);
}

/** Builds each material it is given on one backend, as one renderer builds every program it draws. */
export function oneBackendBuilds(): (material: THREE.Material) => { vertex: string; fragment: string } {
  const renderer = unstartedRenderer();
  return (material) => {
    const builder = builtProgram(material, renderer);
    return { vertex: builder.vertexShader ?? '', fragment: builder.fragmentShader ?? '' };
  };
}
