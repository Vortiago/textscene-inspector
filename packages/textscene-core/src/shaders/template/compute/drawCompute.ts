import * as THREE from 'three';
import { hasNodesHandler } from '../../pipeline/nodeObject.js';
import type { ComputeDraw } from './emitComputePass.js';

/** A value a lowered pass reads by its template name: a uniform's, or a texture. */
export type PassValues = Readonly<Record<string, unknown>>;

/**
 * Draws `draw` into `layer` and `mip` of `target`, its inputs set by name from `values`, without a clear.
 *
 * @canonical Draw a lowered compute pass of a Godot template
 * @perFrame
 */
export function drawCompute(
  gl: THREE.WebGLRenderer,
  draw: ComputeDraw,
  values: PassValues,
  target: THREE.WebGLRenderTarget,
  layer = 0,
  mip = 0
): void {
  try {
    bindValues(draw, values);
    drawPassMesh(gl, draw.mesh, target, layer, mip);
  } finally {
    // The pass outlives the bake, so it goes back to its own placeholders and holds no bake's textures.
    unbound.forEach(restorePlaceholder);
    unbound.clear();
  }
}

/** The placeholder each texture binding held before `bindValues`. Emptied by each `drawCompute`. */
const unbound = new Map<{ value: unknown }, unknown>();

/** @perFrame */
function restorePlaceholder(placeholder: unknown, binding: { value: unknown }): void {
  binding.value = placeholder;
}

/**
 * Sets each of `values` on its binding in `draw`, and records the placeholder it held in `unbound`.
 * @perFrame
 */
function bindValues(draw: ComputeDraw, values: PassValues): void {
  for (const name in values) {
    const binding = draw.textures.get(name) ?? draw.uniforms.get(name);
    if (!binding || !('value' in binding))
      throw new Error(`expected a uniform or texture of the lowered pass, got ${name}`);
    if (draw.textures.has(name)) unbound.set(binding, binding.value);
    binding.value = values[name];
  }
}

/** The pass `drawPassMesh` renders, for `renderPass`. Written only by `drawPassMesh`. */
const pass = {
  gl: null as THREE.WebGLRenderer | null,
  mesh: null as THREE.Mesh | null,
  target: null as THREE.WebGLRenderTarget | null,
  layer: 0,
  mip: 0,
};

/**
 * Draws `mesh`, a node pass over the whole target, into `layer` and `mip` of `target`.
 *
 * @canonical Draw a node pass over a whole render target
 * @perFrame
 */
export function drawPassMesh(
  gl: THREE.WebGLRenderer,
  mesh: THREE.Mesh,
  target: THREE.WebGLRenderTarget,
  layer = 0,
  mip = 0
): void {
  if (!hasNodesHandler(gl))
    throw new Error('expected a nodes handler on the renderer before a node pass draws');
  pass.gl = gl;
  pass.mesh = mesh;
  pass.target = target;
  pass.layer = layer;
  pass.mip = mip;
  withStoredOutput(gl, renderPass);
}

/** @perFrame */
function renderPass(): void {
  const { gl, mesh, target, layer, mip } = pass;
  gl!.setRenderTarget(target, layer, mip);
  gl!.render(mesh!, CAMERA);
}

/** Builds the program of `mesh` for `target`, linked on the driver's threads (`shader_rd.cpp:555`). */
export function compilePassMesh(
  gl: THREE.WebGLRenderer,
  mesh: THREE.Mesh,
  target: THREE.WebGLRenderTarget
): Promise<unknown> {
  if (!hasNodesHandler(gl))
    throw new Error('expected a nodes handler on the renderer before a node pass compiles');
  const previousTarget = gl.getRenderTarget();
  let linked: Promise<unknown> = Promise.resolve();
  try {
    withStoredOutput(gl, () => {
      gl.setRenderTarget(target);
      linked = gl.compileAsync(mesh, CAMERA);
    });
  } finally {
    gl.setRenderTarget(previousTarget);
  }
  return linked;
}

/**
 * Runs `draw` with no tone mapping and a linear output, as a node material's output takes both.
 * @perFrame
 */
function withStoredOutput(gl: THREE.WebGLRenderer, draw: () => void): void {
  const { toneMapping, outputColorSpace } = gl;
  gl.toneMapping = THREE.NoToneMapping;
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  try {
    draw();
  } finally {
    gl.toneMapping = toneMapping;
    gl.outputColorSpace = outputColorSpace;
  }
}

/** Lowered passes read no matrix, so any camera draws them. */
const CAMERA = new THREE.Camera();

/** A target of four 32-bit words a texel, which a pass draws integer lanes into. */
export function wordTarget(width: number, height: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.UnsignedIntType,
    format: THREE.RGBAIntegerFormat,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  target.texture.internalFormat = 'RGBA32UI';
  return target;
}

/** Sets the uniform `name` of `draw`; a name that no reachable statement reads has none. */
export function setPassUniform(draw: ComputeDraw, name: string, value: unknown): void {
  const uniform = draw.uniforms.get(name) as { value: unknown } | undefined;
  if (uniform) uniform.value = value;
}

/** Sets each of `members` as the uniform `block.member` of `draw`. */
export function setBlockMembers(draw: ComputeDraw, block: string, members: object): void {
  for (const [name, value] of Object.entries(members)) setPassUniform(draw, `${block}.${name}`, value);
}
