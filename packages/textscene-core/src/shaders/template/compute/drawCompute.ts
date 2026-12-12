import * as THREE from 'three';
import { hasNodesHandler } from '../../pipeline/nodeObject.js';
import { forgetReplayedProgram, isPassMesh, replayPass } from '../../pipeline/passReplay.js';
import type { ComputeDraw } from './emitComputePass.js';

/** A value a lowered pass reads by its template name: a uniform's, or a texture. */
export type PassValues = Readonly<Record<string, unknown>>;

/** A pass of a Godot template: its mesh, and its uniforms and textures by template name. */
export type TemplatePass = Pick<ComputeDraw, 'mesh' | 'uniforms' | 'textures'>;

/**
 * Draws `draw` into `layer` and `mip` of `target` (the canvas for null), inputs set by name from `values`.
 *
 * @canonical Draw a lowered compute pass of a Godot template
 * @perFrame
 */
export function drawCompute(
  gl: THREE.WebGLRenderer,
  draw: TemplatePass,
  values: PassValues,
  target: THREE.WebGLRenderTarget | null,
  layer = 0,
  mip = 0
): void {
  assertReads(draw, values);
  try {
    bindPresent(draw, values);
    drawPassMesh(gl, draw.mesh, target, layer, mip);
  } finally {
    restorePlaceholders();
  }
}

/**
 * Draws `draw` as `drawCompute` does, from each of `sources` in turn, skipping names it does not read.
 * @perFrame
 */
export function drawComputeReading(
  gl: THREE.WebGLRenderer,
  draw: TemplatePass,
  sources: readonly PassValues[],
  target: THREE.WebGLRenderTarget | null,
  layer = 0,
  mip = 0
): void {
  try {
    for (let index = 0; index < sources.length; index++) bindPresent(draw, sources[index]!);
    drawPassMesh(gl, draw.mesh, target, layer, mip);
  } finally {
    restorePlaceholders();
  }
}

/** The placeholder each texture binding held before `bindPresent`. Emptied after each draw. */
const unbound = new Map<{ value: unknown }, unknown>();

/**
 * The pass outlives the bake, so it goes back to its own placeholders and holds no bake's textures.
 * @perFrame
 */
function restorePlaceholders(): void {
  unbound.forEach(restorePlaceholder);
  unbound.clear();
}

/** @perFrame */
function restorePlaceholder(placeholder: unknown, binding: { value: unknown }): void {
  binding.value = placeholder;
}

type Binding = { value: unknown } | { array: unknown[] };

/** @perFrame */
function assertReads(draw: TemplatePass, values: PassValues): void {
  for (const name in values) {
    if (!draw.textures.has(name) && !draw.uniforms.has(name))
      throw new Error(`expected a uniform or texture of the lowered pass, got ${name}`);
  }
}

/**
 * Sets each of `values` the pass reads on its binding, and records the placeholder it held in `unbound`.
 * @perFrame
 */
function bindPresent(draw: TemplatePass, values: PassValues): void {
  for (const name in values) {
    const binding = draw.textures.get(name) ?? draw.uniforms.get(name);
    if (binding) bind(draw, name, binding as Binding, values[name]);
  }
}

/** @perFrame */
function bind(draw: TemplatePass, name: string, binding: Binding, value: unknown): void {
  if ('array' in binding && Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) binding.array[index] = value[index];
    return;
  }
  if (!('value' in binding))
    throw new Error(`expected a uniform or texture of the lowered pass, got ${name}`);
  if (draw.textures.has(name) && !unbound.has(binding)) unbound.set(binding, binding.value);
  binding.value = value;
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
 * Draws `mesh`, a node pass over the whole target, into `layer` and `mip` of `target`, the canvas for null.
 *
 * @canonical Draw a node pass over a whole render target
 * @perFrame
 */
export function drawPassMesh(
  gl: THREE.WebGLRenderer,
  mesh: THREE.Mesh,
  target: THREE.WebGLRenderTarget | null,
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
  withMipViewport(target, mip, renderPass);
}

/** @perFrame */
function renderPass(): void {
  const { gl, mesh, target, layer, mip } = pass;
  gl!.setRenderTarget(target, layer, mip);
  // A replay draws the program three built under the stored output, so it reads neither setting.
  if (isPassMesh(mesh!) && replayPass(gl!, mesh!)) return;
  forgetReplayedProgram(gl!);
  withStoredOutput(gl!, renderThroughThree);
}

/** @perFrame */
function renderThroughThree(): void {
  pass.gl!.render(pass.mesh!, CAMERA);
}

/** The target's full viewport while `withMipViewport` draws a level. */
const fullViewport = new THREE.Vector4();

/**
 * Runs `draw` with `target`'s viewport at `mip`'s size: three keeps the target's full one for any level.
 * @perFrame
 */
function withMipViewport(target: THREE.WebGLRenderTarget | null, mip: number, draw: () => void): void {
  if (!target || mip === 0) return draw();
  const full = fullViewport.copy(target.viewport);
  target.viewport.set(0, 0, Math.max(1, target.width >> mip), Math.max(1, target.height >> mip));
  try {
    draw();
  } finally {
    target.viewport.copy(full);
  }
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
