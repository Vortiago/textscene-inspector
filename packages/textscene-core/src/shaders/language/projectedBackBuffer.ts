import { spendCompileWork } from './compileWork.js';
import { ShadingLanguageError } from './shadingLanguageError.js';
import { isBackBufferHint, type CallNode, type FunctionNode, type ShaderNode } from './shaderTree.js';
import { everyExpressionIn, isCall } from './treeWalk.js';

const PROJECTED_CALLS: ReadonlySet<string> = new Set(['textureProj', 'textureProjLod', 'textureProjGrad']);

/** Throws for a projected back buffer read: Forward+ reads only `.xy` (shader_compiler.cpp:1362). */
export function refuseProjectedBackBufferReads(shader: ShaderNode): void {
  const buffersIn = backBufferNamesByFunction(shader);
  for (const fn of shader.functions) {
    const buffers = buffersIn.get(fn.name)!;
    for (const part of everyExpressionIn(fn.body)) {
      if (!isCall(part) || !PROJECTED_CALLS.has(part.rname)) continue;
      const [sampler] = part.operands;
      if (sampler?.kind === 'variable' && buffers.has(sampler.name))
        throw new ShadingLanguageError(
          `Godot passes only '.xy' of a back buffer's coordinate, so GLSL has no '${part.rname}' for '${sampler.name}' and the GPU compiler refuses Godot's GLSL.`,
          part.position
        );
    }
  }
}

/** The names that hold a back buffer in each function: the hinted uniforms, and each parameter passed one. */
function backBufferNamesByFunction(shader: ShaderNode): ReadonlyMap<string, Set<string>> {
  const uniforms = shader.uniforms.filter(({ hint }) => isBackBufferHint(hint)).map(({ name }) => name);
  const names = new Map(shader.functions.map((fn) => [fn.name, new Set(uniforms)]));
  const byName = new Map(shader.functions.map((fn) => [fn.name, fn]));
  let isGrowing = true;
  while (isGrowing) {
    isGrowing = false;
    for (const fn of shader.functions)
      for (const call of callsIn(fn)) {
        spendCompileWork(1, call.position);
        // eslint-disable-next-line work/nested-loop-spends-work -- the parameters are this call's own arguments.
        for (const parameter of parametersPassedBuffers(
          call,
          byName.get(call.function),
          names.get(fn.name)!
        )) {
          const calleeNames = names.get(call.function)!;
          if (calleeNames.has(parameter)) continue;
          calleeNames.add(parameter);
          isGrowing = true;
        }
      }
  }
  return names;
}

function* callsIn(fn: FunctionNode): Generator<CallNode> {
  for (const part of everyExpressionIn(fn.body)) if (isCall(part)) yield part;
}

/** The parameters of `callee` that `call` passes one of `buffers`, none for a built-in. */
function parametersPassedBuffers(
  call: CallNode,
  callee: FunctionNode | undefined,
  buffers: ReadonlySet<string>
): readonly string[] {
  if (!callee) return [];
  return call.operands.flatMap((operand, index) =>
    operand.kind === 'variable' && buffers.has(operand.name) ? [callee.arguments[index]!.name] : []
  );
}
