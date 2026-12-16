import { CompileWorkError, withCompileWork } from '../../language/compileWork.js';
import {
  colorCountOf,
  computePasses,
  type ComputePass,
  type ComputeTarget,
} from '../../template/compute/computePasses.js';
import {
  emitComputePass,
  UnemittedCallError,
  type ComputeDraw,
} from '../../template/compute/emitComputePass.js';
import { canDrawResource, canReadBackTarget } from '../../template/compute/tiledDispatch.js';
import { PASS_NAME_PREFIX } from '../../template/compute/passNames.js';
import type { TemplateDeclaration } from '../../template/templateTree.js';
import type { FunctionNode } from '../../language/shaderTree.js';
import { everyExpression, everyStatement, statementExpressions } from '../../language/treeWalk.js';
import { isMultisampleType } from '../../language/types.js';
import { workgroupSizeOf, type ComputeProgram } from '../computeProgram.js';
import type { ComputeDispatch } from '../dispatchTypes.js';
import { formatOfName } from '../cpu/images.js';
import { hasCrossGroupAtomics } from '../groupIndependence.js';
import { DRAW_TRIPS_AT_MOST, unboundedLoopOf } from './boundedLoops.js';
import { switchSharingDeclaration } from './switchScope.js';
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
  const axis = program.workgroup.findIndex(({ id }) => id !== undefined);
  if (axis >= 0) return `local_size_${'xyz'[axis]}_id, a workgroup size the WebGL2 passes do not set`;
  if (hasCrossGroupAtomics(program)) return 'an atomic whose returned value a draw cannot give';
  const loop = unboundedLoopOf(program);
  if (loop)
    return `a loop at line ${loop.position.line} that no constant bounds within ${DRAW_TRIPS_AT_MOST} trips, which a draw cannot stop`;
  const sharingSwitch = switchSharingDeclaration(program);
  if (sharingSwitch)
    return `a declaration in a switch label at line ${sharingSwitch.position.line}, whose scope the draw's block per label splits`;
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

const isPassPrefixed = (name: string) => name.startsWith(PASS_NAME_PREFIX);

/** A name a function declares or reads with the passes' prefix. */
function prefixedNameIn(definition: FunctionNode): string | undefined {
  if (isPassPrefixed(definition.name)) return definition.name;
  for (const { name } of definition.arguments) if (isPassPrefixed(name)) return name;
  for (const statement of everyStatement(definition.body)) {
    if (statement.kind === 'declaration')
      for (const { name } of statement.declarators) if (isPassPrefixed(name)) return name;
    for (const expression of statementExpressions(statement))
      for (const part of everyExpression(expression))
        if (part.kind === 'variable' && isPassPrefixed(part.name)) return part.name;
  }
  return undefined;
}

/** A name of the declaration with the passes' prefix. */
function prefixedNameOf(declaration: TemplateDeclaration): string | undefined {
  switch (declaration.kind) {
    case 'function':
      return prefixedNameIn(declaration);
    case 'global':
      return declaration.declarators.find(({ name }) => isPassPrefixed(name))?.name;
    case 'interface block': {
      const members = declaration.members.flatMap((member) =>
        member.kind === 'block member' ? member.name : []
      );
      return [declaration.blockName, declaration.instanceName ?? '', ...members].find(isPassPrefixed);
    }
    case 'struct':
      return isPassPrefixed(declaration.name) ? declaration.name : undefined;
    default:
      return undefined;
  }
}

/** A program's own name with the passes' prefix, which a name the lowering adds would hide or redeclare. */
function passPrefixedName(program: ComputeProgram): string | undefined {
  for (const declaration of program.stage.declarations) {
    const name = prefixedNameOf(declaration);
    if (name) return name;
  }
  return undefined;
}

/** ANGLE, under Chrome, Edge and Safari, gives at most 8 (Constants.h IMPLEMENTATION_MAX_DRAW_BUFFERS). */
const DRAW_BUFFERS_AT_MOST = 8;

function plannedWithin(program: ComputeProgram): Webgl2Plan {
  const declared = declaredReason(program);
  if (declared) return { reason: declared };
  const prefixed = passPrefixedName(program);
  if (prefixed) return { reason: `${prefixed} takes the prefix of the names the WebGL2 passes add` };
  let passes: ComputePass[];
  try {
    passes = computePasses(program.stage);
  } catch (error) {
    return { reason: `the WebGL2 lowering refuses it: ${messageOf(error)}` };
  }
  const unread = passes.find((pass) => !canReadBackTarget(pass.target));
  if (unread) return { reason: unreadReason(unread.target) };
  const crowded = passes.find(({ target }) => colorCountOf(target) > DRAW_BUFFERS_AT_MOST);
  if (crowded)
    return {
      reason: `a pass that stores ${colorCountOf(crowded.target)} colours, past the ${DRAW_BUFFERS_AT_MOST} draw buffers a WebGL2 browser gives`,
    };
  try {
    return { draws: passes.map((pass) => emitComputePass(pass)) };
  } catch (error) {
    if (error instanceof UnemittedCallError) return { reason: error.message };
    return { reason: `the WebGL2 passes cannot emit it: ${messageOf(error)}` };
  }
}

/** Why `draws` cannot run `dispatch`: a direct image pass runs only the invocations at z 0. */
export function dispatchReason(
  draws: readonly ComputeDraw[],
  program: ComputeProgram,
  dispatch: ComputeDispatch
): string | undefined {
  const depth = dispatch.groups[2] * workgroupSizeOf(program, dispatch)[2];
  if (depth <= 1) return undefined;
  const direct = draws.find((draw) => draw.target.kind === 'image' && !draw.target.isEachLayer)?.target;
  return direct?.kind === 'image'
    ? `${direct.name} is stored by ${depth} invocations along z, of which a pass per texel runs the first`
    : undefined;
}
