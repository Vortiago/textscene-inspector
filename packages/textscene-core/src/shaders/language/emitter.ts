import { Fn } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { type BodyEmitter, CalledFunctions, parameterValue } from './emitCall.js';
import type { EmitContext } from './emitExpression.js';
import { EmitScope } from './emitScope.js';
import { StatementEmitter } from './emitStatement.js';
import { emittedTree, type EmittedTree } from './emittedTree.js';
import type { Value } from './emitValue.js';
import type { Argument, FunctionNode, ShaderNode, StructOf, ValueType } from './shaderTree.js';
import { typeName, withConstantsFirst } from './treeWalk.js';
import { shapeOf } from './types.js';

/** Throws for a struct, an array, or an `out` or `inout` argument, which is no one node. */
export interface TranspiledFunction {
  readonly name: string;
  /** A value type, or `void`. */
  readonly returnType: ValueType;
  readonly arguments: readonly Argument[];
  call(args: readonly Node[]): Node;
}

/** The tree holds only transpiled rows (`checkTranspiled`). A body reads each uniform from `uniforms`. */
export function emitShader(
  shader: ShaderNode,
  uniforms: ReadonlyMap<string, Value>
): ReadonlyMap<string, TranspiledFunction> {
  const structs = new Map(shader.structs.map((struct) => [struct.name, struct]));
  const structOf: StructOf = (type) => structs.get(type);
  const trees = new Map(
    shader.functions.map((definition) => [
      definition.name,
      emittedTree({ ...definition, body: withConstantsFirst(shader, definition) }, structOf),
    ])
  );
  const body: BodyEmitter = (tree, names) =>
    new StatementEmitter(tree.folding, context).body(
      tree.lowered.body,
      EmitScope.of(new Map([...uniforms, ...names]))
    );
  const context: EmitContext = { structOf, functions: new CalledFunctions(trees, structOf, body, uniforms) };
  return new Map([...trees].map(([name, tree]) => [name, calledInPlace(tree, body, context)]));
}

function calledInPlace(
  tree: EmittedTree,
  body: BodyEmitter,
  { structOf, functions }: EmitContext
): TranspiledFunction {
  const definition = tree.lowered;
  return {
    name: definition.name,
    returnType: definition.returnType,
    arguments: definition.arguments,
    call(args) {
      if (args.length !== definition.arguments.length) {
        throw new Error(
          `expected ${definition.arguments.length} arguments for ${definition.name}, got ${args.length}`
        );
      }
      const misfit = misfitForOneNode(definition);
      if (misfit !== undefined)
        throw new Error(`expected ${definition.name} to take and give one node each, but ${misfit}`);
      return Fn((builder: object) => {
        functions.buildingFor(builder);
        const names = new Map<string, Value>(
          definition.arguments.map((argument, index) => [
            argument.name,
            parameterValue(argument, args[index]!, tree.written, structOf),
          ])
        );
        return body(tree, names);
      })() as unknown as Node;
    },
  };
}

/** A struct, an array or an argument the call writes has no one node. */
function misfitForOneNode(definition: FunctionNode): string | undefined {
  const argument = definition.arguments.find(
    (candidate) => candidate.qualifier !== 'in' || !isOneValue(candidate.type, candidate.arraySize ?? 0)
  );
  if (argument)
    return `its argument ${argument.name} is ${argument.qualifier} ${typeName(argument.type, argument.arraySize ?? 0)}`;
  const { returnType, returnArraySize = 0 } = definition;
  if (returnType !== 'void' && !isOneValue(returnType, returnArraySize))
    return `it returns ${typeName(returnType, returnArraySize)}`;
  return undefined;
}

const isOneValue = (type: ValueType, arraySize: number) => arraySize === 0 && shapeOf(type) !== undefined;
