import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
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
  const start = bound;
  try {
    bindPresent(draw, values, start);
    drawPassMesh(gl, draw.mesh, target, layer, mip);
  } finally {
    restorePlaceholders(start);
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
  const start = bound;
  try {
    for (let index = 0; index < sources.length; index++) bindPresent(draw, sources[index]!, start);
    drawPassMesh(gl, draw.mesh, target, layer, mip);
  } finally {
    restorePlaceholders(start);
  }
}

type Slot = { value: unknown };

interface SavedTexture {
  slot: Slot | undefined;
  value: unknown;
}

// A draw owns the suffix it pushes. Nested passes can bind the same texture slot independently.
const saved: SavedTexture[] = [];
let bound = 0;

/**
 * Several input groups can write the same texture. Save its first value once for this pass.
 * @perFrame
 */
function rememberTexture(slot: Slot, start: number): void {
  for (let i = start; i < bound; i++) if (saved[i]!.slot === slot) return;
  const value = slot.value;
  const entry = (saved[bound++] ??= { slot: undefined, value: undefined });
  entry.slot = slot;
  entry.value = value;
}

/** @perFrame */
function restorePlaceholders(start: number): void {
  while (bound > start) {
    const entry = saved[--bound]!;
    const { slot, value } = entry;
    entry.slot = undefined;
    entry.value = undefined;
    slot!.value = value;
  }
}

type Binding = Slot | { array: unknown[] };

/** @perFrame */
function assertReads(draw: TemplatePass, values: PassValues): void {
  for (const name in values) {
    if (!draw.textures.has(name) && !draw.uniforms.has(name))
      throw new Error(`expected a uniform or texture of the lowered pass, got ${name}`);
  }
}

/**
 * Sets each of `values` the pass reads on its binding, and saves its first texture value.
 * @perFrame
 */
function bindPresent(draw: TemplatePass, values: PassValues, start: number): void {
  for (const name in values) {
    const binding = draw.textures.get(name) ?? draw.uniforms.get(name);
    if (binding) bind(draw, name, binding as Binding, values[name], start);
  }
}

/** @perFrame */
function bind(draw: TemplatePass, name: string, binding: Binding, value: unknown, start: number): void {
  if ('array' in binding && Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) binding.array[index] = value[index];
    return;
  }
  if (!('value' in binding))
    throw new Error(`expected a uniform or texture of the lowered pass, got ${name}`);
  if (draw.textures.has(name)) rememberTexture(binding, start);
  binding.value = value;
}

/** The pass `drawPassMesh` renders, for `renderPass`. Written only by `drawPassMesh`. */
const pass = {
  gl: null as THREE.WebGLRenderer | null,
  mesh: null as THREE.Mesh | THREE.Points | null,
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
  mesh: THREE.Mesh | THREE.Points,
  target: THREE.WebGLRenderTarget | null,
  layer = 0,
  mip = 0
): void {
  if (!hasNodesHandler(gl))
    throw new Error('expected a nodes handler on the renderer before a node pass draws');
  const { gl: previous, mesh: priorMesh, target: priorTarget, layer: priorLayer, mip: priorMip } = pass;
  pass.gl = gl;
  pass.mesh = mesh;
  pass.target = target;
  pass.layer = layer;
  pass.mip = mip;
  try {
    withMipViewport(target, mip, renderPass);
  } finally {
    pass.gl = previous;
    pass.mesh = priorMesh;
    pass.target = priorTarget;
    pass.layer = priorLayer;
    pass.mip = priorMip;
  }
}

/** @perFrame */
function renderPass(): void {
  const { gl, mesh, target, layer, mip } = pass;
  gl!.setRenderTarget(target, layer, mip);
  // A replay draws the program three built under the stored output, so it reads neither setting.
  if (isPassMesh(mesh!) && replayPass(gl!, mesh!, CAMERA)) return;
  forgetReplayedProgram(gl!);
  withStoredOutput(gl!, renderThroughThree);
}

/** @perFrame */
function renderThroughThree(): void {
  pass.gl!.render(pass.mesh!, CAMERA);
}

/**
 * Runs `draw` with `target`'s viewport at `mip`'s size: three keeps the target's full one for any level.
 * @perFrame
 */
function withMipViewport(target: THREE.WebGLRenderTarget | null, mip: number, draw: () => void): void {
  if (!target || mip === 0) return draw();
  const { x, y, z, w } = target.viewport;
  target.viewport.set(0, 0, Math.max(1, target.width >> mip), Math.max(1, target.height >> mip));
  try {
    draw();
  } finally {
    target.viewport.set(x, y, z, w);
  }
}

/** Builds the program of `mesh` for `target`, linked on the driver's threads (`shader_rd.cpp:555`). */
export function compilePassMesh(
  gl: THREE.WebGLRenderer,
  mesh: THREE.Mesh | THREE.Points,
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
/** @perFrame */
export function setPassUniform(draw: ComputeDraw, name: string, value: unknown): void {
  const uniform = draw.uniforms.get(name) as { value: unknown } | undefined;
  if (uniform) uniform.value = value;
}

/**
 * Sets each of `members` as the uniform `block.member` of `draw`.
 * @perFrame
 */
export function setBlockMembers(draw: ComputeDraw, block: string, members: object): void {
  // `for...in` and kept names, not `Object.entries` and a template: no array or string per member.
  const names = blockNames(draw, block);
  for (const name in members)
    setPassUniform(
      draw,
      names.get(name) ?? memberName(names, block, name),
      (members as Record<string, unknown>)[name]
    );
}

/** Each draw's `block.member` uniform names by block, which go with the draw. */
const blockNamesOf = perObject((_draw: ComputeDraw) => new Map<string, Map<string, string>>());

/** @perFrame */
function blockNames(draw: ComputeDraw, block: string): Map<string, string> {
  const byBlock = blockNamesOf(draw);
  return byBlock.get(block) ?? newBlockNames(byBlock, block);
}

/** @notPerFrame runs once for each block of a draw */
function newBlockNames(byBlock: Map<string, Map<string, string>>, block: string): Map<string, string> {
  const names = new Map<string, string>();
  byBlock.set(block, names);
  return names;
}

/** @notPerFrame runs once for each member of a block */
function memberName(names: Map<string, string>, block: string, member: string): string {
  const name = `${block}.${member}`;
  names.set(member, name);
  return name;
}
