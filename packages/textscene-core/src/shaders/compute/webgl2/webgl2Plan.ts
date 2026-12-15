import { computePasses, type ComputePass } from '../../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../../template/compute/emitComputePass.js';
import type { ComputeProgram } from '../computeProgram.js';
import { formatOfName } from '../cpu/images.js';
import { hasCrossGroupAtomics } from '../groupIndependence.js';
import { everyExpressionIn, isCall, someIn } from '../../language/treeWalk.js';

/** The draws that run a program, or why the existing WebGL2 lowering cannot run all of it. */
export type Webgl2Plan = { readonly draws: readonly ComputeDraw[] } | { readonly reason: string };

/** Targets the WebGL2 path draws and reads back: a fragment per texel, or a group's shared tile. */
const DRAWN_TARGETS = new Set(['image', 'tile', 'shared']);

/** A float or normalised channel survives a float target; an integer one needs the CPU path's bytes. */
const isFloatImage = (format: string | undefined) => {
  const encoding = format && formatOfName(format)?.encoding;
  return encoding === 'float' || encoding === 'half' || encoding === 'unorm';
};

/** Built-ins no Godot compute template calls, so the WebGL2 passes have no emitter for them. */
const UNEMITTED_CALLS = new Set(['imageSize', 'imageSamples']);

/** The first call in `program` the WebGL2 passes do not emit, or nothing. */
function unemittedCall(program: ComputeProgram): string | undefined {
  let found: string | undefined;
  program.stage.declarations.some(
    (declaration) =>
      declaration.kind === 'function' &&
      someIn(everyExpressionIn(declaration.body), (node) => {
        if (isCall(node) && UNEMITTED_CALLS.has(node.function)) found = node.function;
        return found !== undefined;
      })
  );
  return found;
}

/** Why the program needs the CPU path, from what it declares, or nothing. */
function declaredReason(program: ComputeProgram): string | undefined {
  for (const resource of program.resources) {
    const where = `${resource.name} (set ${resource.set}, binding ${resource.binding})`;
    if (resource.count !== undefined)
      return `${where} is an array of ${resource.type}, which the WebGL2 passes do not bind`;
    if (resource.kind === 'storage buffer' || resource.kind === 'uniform buffer')
      return `${where} is a buffer, whose bytes only the CPU path lays out`;
    if (resource.kind === 'image' && !resource.format)
      return `${where} takes the bound image's format, which the plan made before a dispatch does not know`;
    if (resource.kind === 'image' && !isFloatImage(resource.format))
      return `${where} holds ${resource.format}, an integer format the WebGL2 path does not draw`;
    if (resource.type && !/^(image|sampler)2D$/.test(resource.type))
      return `${where} is a ${resource.type}; the WebGL2 path binds float 2D images only`;
  }
  if (program.pushConstant) return 'a push constant block, which the WebGL2 path does not bind';
  if (program.specializationConstants.length > 0)
    return 'specialisation constants, which the WebGL2 path does not set';
  if (hasCrossGroupAtomics(program)) return 'an atomic whose returned value a draw cannot give';
  const unemitted = unemittedCall(program);
  if (unemitted) return `a call to ${unemitted}, which the WebGL2 passes do not emit`;
  return undefined;
}

/** Plans `program` on the existing WebGL2 passes only when they run every part of it. */
export function webgl2Plan(program: ComputeProgram): Webgl2Plan {
  const declared = declaredReason(program);
  if (declared) return { reason: declared };
  let passes: ComputePass[];
  try {
    passes = computePasses(program.stage);
  } catch (error) {
    return {
      reason: `the WebGL2 lowering refuses it: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const undrawn = passes.find((pass) => !DRAWN_TARGETS.has(pass.target.kind));
  if (undrawn) return { reason: `a ${undrawn.target.kind} pass, which the WebGL2 path does not read back` };
  const layered = passes.find(
    (pass) => pass.target.kind === 'image' && (pass.target.layer ?? pass.target.layers)
  );
  if (layered) return { reason: 'a layered image pass, which the WebGL2 path does not read back' };
  try {
    return { draws: passes.map((pass) => emitComputePass(pass)) };
  } catch (error) {
    return { reason: `the WebGL2 passes cannot emit it: ${messageOf(error)}` };
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
