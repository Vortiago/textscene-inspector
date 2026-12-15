import { CompileWorkError, withCompileWork } from '../../language/compileWork.js';
import { computePasses, type ComputePass, type ComputeTarget } from '../../template/compute/computePasses.js';
import {
  emitComputePass,
  UnemittedCallError,
  type ComputeDraw,
} from '../../template/compute/emitComputePass.js';
import { canDrawResource, canReadBackTarget } from '../../template/compute/tiledDispatch.js';
import { isMultisampleType } from '../../language/types.js';
import { workgroupSizeOf, type ComputeProgram } from '../computeProgram.js';
import type { ComputeDispatch } from '../dispatchTypes.js';
import { groupCountOf, invocationCount } from '../dispatchCompute.js';
import { formatOfName } from '../cpu/images.js';
import { hasCrossGroupAtomics } from '../groupIndependence.js';
import { DRAW_TRIPS_AT_MOST, unboundedLoopOf } from './boundedLoops.js';
import { storeWritingState } from './storeSideEffects.js';
import { imageLoadedAfterStore } from './loadedAfterStore.js';

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The draws that run a program, or why the existing WebGL2 lowering cannot run all of it. */
export type Webgl2Plan = { readonly draws: readonly ComputeDraw[] } | { readonly reason: string };

/** A float or normalised channel survives a float target; an integer one needs the CPU path's bytes. */
const isFloatImage = (format: string | undefined) => {
  const encoding = format && formatOfName(format)?.encoding;
  return encoding === 'float' || encoding === 'half' || encoding === 'unorm';
};

/** Two resources at one binding are one slot, which the WebGL2 path, keyed by name, cannot share. */
function sharedBindingReason({ resources }: ComputeProgram): string | undefined {
  const named = new Map<string, string>();
  for (const { name, set, binding } of resources) {
    const key = `set ${set}, binding ${binding}`;
    const first = named.get(key);
    if (first !== undefined)
      return `${first} and ${name} share ${key}, which the WebGL2 path draws as two targets`;
    named.set(key, name);
  }
  return undefined;
}

/** Why the program needs the CPU path, from what it declares, or nothing. */
function declaredReason(program: ComputeProgram): string | undefined {
  const shared = sharedBindingReason(program);
  if (shared) return shared;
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
    if (resource.type && isMultisampleType(resource.type))
      return `${where} is a ${resource.type}, which WebGL2 cannot read in a pass`;
    if (resource.type && !canDrawResource(resource.type))
      return `${where} is a ${resource.type}; the WebGL2 path binds float 2D images only`;
  }
  if (program.pushConstant) return 'a push constant block, which the WebGL2 path does not bind';
  if (program.specializationConstants.length > 0)
    return 'specialisation constants, which the WebGL2 path does not set';
  if (hasCrossGroupAtomics(program)) return 'an atomic whose returned value a draw cannot give';
  const loop = unboundedLoopOf(program);
  if (loop)
    return `a loop at line ${loop.position.line} that no constant bounds within ${DRAW_TRIPS_AT_MOST} trips, which a draw cannot stop`;
  const writing = storeWritingState(program);
  if (writing)
    return `the store at line ${writing.position.line} has an operand that writes state, which a pass per image drops`;
  const reloaded = imageLoadedAfterStore(program);
  if (reloaded !== undefined)
    return `${reloaded} is loaded after a store to it in one invocation, which a WebGL2 pass reads from before the dispatch`;
  return undefined;
}

/** Why the WebGL2 path cannot read `target` back. */
const unreadReason = (target: ComputeTarget) =>
  target.kind === 'image'
    ? 'a layered image pass, which the WebGL2 path does not read back'
    : `a ${target.kind} pass, which the WebGL2 path does not read back`;

/** Plans `program` on the existing WebGL2 passes only when they run every part of it. */
export function webgl2Plan(program: ComputeProgram): Webgl2Plan {
  try {
    return withCompileWork(() => plannedWithin(program));
  } catch (error) {
    if (error instanceof CompileWorkError) return { reason: `planning it: ${error.reason}` };
    throw error;
  }
}

function plannedWithin(program: ComputeProgram): Webgl2Plan {
  const declared = declaredReason(program);
  if (declared) return { reason: declared };
  let passes: ComputePass[];
  try {
    passes = computePasses(program.stage);
  } catch (error) {
    return { reason: `the WebGL2 lowering refuses it: ${messageOf(error)}` };
  }
  const unread = passes.find((pass) => !canReadBackTarget(pass.target));
  if (unread) return { reason: unreadReason(unread.target) };
  try {
    return { draws: passes.map((pass) => emitComputePass(pass)) };
  } catch (error) {
    if (error instanceof UnemittedCallError) return { reason: error.message };
    return { reason: `the WebGL2 passes cannot emit it: ${messageOf(error)}` };
  }
}

/** A draw has no abort, so a larger dispatch runs on the workers; a 4096 by 4096 image fits. */
const DRAWN_INVOCATIONS_AT_MOST = 2 ** 24;

/** Why `draws` cannot run `dispatch`: past the drawn invocations, or a direct image pass run only at z 0. */
export function dispatchReason(
  draws: readonly ComputeDraw[],
  program: ComputeProgram,
  dispatch: ComputeDispatch
): string | undefined {
  const workgroupSize = workgroupSizeOf(program, dispatch);
  const invocations = invocationCount(workgroupSize, groupCountOf(dispatch));
  if (invocations > DRAWN_INVOCATIONS_AT_MOST)
    return `its ${invocations} invocations pass the ${DRAWN_INVOCATIONS_AT_MOST} a draw runs without an abort`;
  const depth = dispatch.groups[2] * workgroupSize[2];
  if (depth <= 1) return undefined;
  const direct = draws.find((draw) => draw.target.kind === 'image' && !draw.target.isEachLayer)?.target;
  return direct?.kind === 'image'
    ? `${direct.name} is stored by ${depth} invocations along z, of which a pass per texel runs the first`
    : undefined;
}
