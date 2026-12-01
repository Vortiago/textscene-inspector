import { Fn, int, property, struct } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { EmittedTree } from './emittedTree.js';
import { isSamplerType, isTextureType } from './types.js';
import type { Lanes } from './glslangCalls.js';
import { GuardFolding } from './guardFolding.js';
import { isArrayType, wholeArrays } from './wholeArray.js';
import {
  copyInto,
  inVar,
  isArrayValue,
  leafTypes,
  leavesOf,
  type StructOf,
  uniformViewId,
  type Value,
  valueOfLeaves,
  variablesOf,
  variablesWithLeaves,
} from './emitValue.js';
import type { Argument } from './shaderTree.js';
import { SamplerChoice } from './textureCalls.js';

/** The value of a function's body, run with the values of its arguments by name. */
export type BodyEmitter = (tree: EmittedTree, names: ReadonlyMap<string, Value>) => Value | undefined;

export interface CallResult {
  /** The function's result, or the call node of a function that gives back nothing. */
  readonly result: Value;
  /** The value of each `out` and `inout` parameter after the call, in the order of the parameters. */
  readonly written: readonly Value[];
}

/** Written only by `CalledFunctions.buildingFor`: the next function number of each build. */
// eslint-disable-next-line no-restricted-syntax -- perObject is outside the shader module, which imports only its own files (ADR-0072).
const functionCounts = new WeakMap<object, { next: number }>();

/** The GLSL functions of one shader, each built at its first call. */
export class CalledFunctions {
  /** One map per build: three reuses a layout function's first code and names (`NodeBuilder.js:2759`). */
  private readonly builtBy = new WeakMap<object, Map<string, GlslFunction>>();

  /** The functions of the build under way. Written only by `buildingFor`. */
  private built = new Map<string, GlslFunction>();

  /** The build's function count, which every stage it emits shares, so two emits name no struct twice. */
  private count = { next: 0 };

  /** Written only by `constantResult`, once for each function: nothing for one that does not fold. */
  private readonly constantResults = new Map<string, Lanes | undefined>();

  constructor(
    private readonly trees: ReadonlyMap<string, EmittedTree>,
    private readonly structOf: StructOf,
    private readonly body: BodyEmitter,
    private readonly globals: ReadonlyMap<string, Value>
  ) {}

  /** The lanes a call of `name` gives when its one `return` rests on literals alone, as `sc_packed_0()`. */
  constantResult(name: string): Lanes | undefined {
    if (!this.constantResults.has(name)) this.constantResults.set(name, this.foldedReturn(name));
    return this.constantResults.get(name);
  }

  private foldedReturn(name: string): Lanes | undefined {
    const definition = this.trees.get(name);
    const statements = definition?.lowered.body.statements ?? [];
    const [only] = statements;
    if (!definition || definition.lowered.arguments.length > 0 || statements.length !== 1) return undefined;
    if (only?.kind !== 'control flow' || only.flow !== 'FLOW_OP_RETURN') return undefined;
    const guards = new GuardFolding(
      definition.folding,
      (global) => this.globals.get(global),
      (called) => this.constantResult(called)
    );
    return guards.lanesOf(only.expressions[0]!);
  }

  /** Builds the functions that `builder`'s program calls apart from every other build's. */
  buildingFor(builder: object): void {
    let built = this.builtBy.get(builder);
    if (!built) {
      built = new Map();
      this.builtBy.set(builder, built);
    }
    this.built = built;
    let count = functionCounts.get(builder);
    if (!count) functionCounts.set(builder, (count = { next: 0 }));
    this.count = count;
  }

  /** With a value for each argument but an `out` one. */
  call(name: string, args: readonly (Value | undefined)[]): CallResult {
    return this.functionNamed(name, args).call(args).called;
  }

  /** TSL drops a statement call and an unread variable, so an unread call gets a variable of its own. */
  callAsStatement(name: string, args: readonly (Value | undefined)[]): CallResult {
    const { called, node, isHeld, type } = this.functionNamed(name, args).call(args);
    if (!isHeld || called.written.length === 0) (property(type) as unknown as Node).assign(node);
    return called;
  }

  /** A GLSL function per set of textures and uniform views it reads in place: TSL passes no sampler. */
  private functionNamed(name: string, args: readonly (Value | undefined)[]): GlslFunction {
    const tree = this.trees.get(name);
    if (tree === undefined) throw new Error(`expected a function ${name} in the shader`);
    const samplers = samplerArguments(tree.lowered.arguments, args);
    const views = viewArguments(tree, args);
    const key = [
      name,
      ...[...samplers.values()].map(samplerKey),
      ...[...views].map(([argument, view]) => `${argument}=${uniformViewId(view)}`),
    ].join(' ');
    let built = this.built.get(key);
    if (built === undefined) {
      // GLSL ES reserves every name with two underscores in a row (section 3.8), as in `_unpack`'s.
      const glslName = `sl${this.count.next++}_${tree.lowered.rname}`.replace(/__+/g, '_');
      built = new GlslFunction(tree, glslName, this.structOf, this.body, new Map([...samplers, ...views]));
      this.built.set(key, built);
    }
    return built;
  }
}

/** An argument of a function as GLSL passes it: its leaves, and whether the call writes it. */
interface Parameter {
  readonly argument: Argument;
  readonly leafCount: number;
  readonly isWritten: boolean;
}

/** Gives back result leaves, then each `out` and `inout` leaf: one leaf as the return, more as a struct. */
class GlslFunction {
  private readonly fn: (...leaves: Node[]) => Node;
  private readonly parameters: readonly Parameter[];
  private readonly resultCount: number;
  private readonly outputCount: number;
  /** The GLSL return type: a value type, `int` for no output, or the struct of the outputs. */
  private readonly type: string;
  /** Three's GLSL parser cannot return an array, so more than one leaf or an array is a struct. */
  private readonly isStruct: boolean;

  constructor(
    private readonly tree: EmittedTree,
    name: string,
    private readonly structOf: StructOf,
    body: BodyEmitter,
    /** The sampler and uniform-view arguments, by name, which the body reads as the call gives them. */
    private readonly fixed: ReadonlyMap<string, Value>
  ) {
    const definition = tree.lowered;
    const typesOf = (argument: Argument) => {
      if (isTextureArgument(argument.type)) return samplerLeafTypes(fixed.get(argument.name)!);
      if (fixed.has(argument.name)) return [];
      return leafTypes(argument.type, argument.arraySize ?? 0, structOf);
    };
    this.parameters = definition.arguments.map((argument) => ({
      argument,
      leafCount: typesOf(argument).length,
      isWritten: argument.qualifier !== 'in',
    }));
    const inputTypes = definition.arguments
      .filter((argument) => argument.qualifier !== 'out')
      .flatMap(typesOf);
    const resultTypes =
      definition.returnType === 'void'
        ? []
        : leafTypes(definition.returnType, definition.returnArraySize ?? 0, structOf);
    const outputTypes = [
      ...resultTypes,
      ...definition.arguments.filter((argument) => argument.qualifier !== 'in').flatMap(typesOf),
    ];
    this.resultCount = resultTypes.length;
    this.outputCount = outputTypes.length;
    this.isStruct = outputTypes.length > 1 || outputTypes.some(isArrayType);
    const structName = `${name}_results`;
    const outputs = this.isStruct ? struct(membersOf(outputTypes), structName) : undefined;
    this.type = outputs ? structName : (outputTypes[0] ?? UNREAD_TYPE);
    // Two parameters, so TSL hands the inputs to a function of none too.
    const jsFunc = (inputs: Iterable<Node>, _builder: unknown) => {
      const leaves = this.output(body, wholeArrays([...inputs], inputTypes));
      if (outputs) return outputs(...(wholeArrays(leaves, outputTypes) as never[]));
      return leaves[0] ?? int(0);
    };
    this.fn = Fn(jsFunc as never).setLayout({
      name,
      type: this.type,
      inputs: inputTypes.map((inputType, index) => ({ name: `p${index}`, type: inputType })),
    }) as unknown as (...leaves: Node[]) => Node;
  }

  /** The call, its node, and whether a variable holds the node where the call stands. */
  call(args: readonly (Value | undefined)[]): {
    called: CallResult;
    node: Node;
    isHeld: boolean;
    type: string;
  } {
    const leaves = this.parameters.flatMap(({ argument }, index) => {
      if (argument.qualifier === 'out') return [];
      if (isTextureArgument(argument.type)) return samplerLeaves(args[index]!);
      if (this.fixed.has(argument.name)) return [];
      return this.leavesOfValue(args[index]!, argument.type, argument.arraySize ?? 0);
    });
    const node = this.fn(...leaves);
    // Held where it stands, so it runs once and before any later read of the place.
    const isHeld = this.isStruct || this.outputCount > this.resultCount;
    const outputs = isHeld ? this.heldOutputs(inVar(node)) : [node];
    const definition = this.tree.lowered;
    const result =
      this.resultCount === 0
        ? node
        : valueOfLeaves(
            definition.returnType,
            definition.returnArraySize ?? 0,
            this.structOf,
            outputs.slice(0, this.resultCount)
          );
    const writtenParameters = this.parameters.filter((parameter) => parameter.isWritten);
    const written = splitLeaves(outputs.slice(this.resultCount), writtenParameters).map((parts, index) => {
      const { argument } = writtenParameters[index]!;
      return valueOfLeaves(argument.type, argument.arraySize ?? 0, this.structOf, parts);
    });
    return { called: { result, written }, node, isHeld, type: this.type };
  }

  private heldOutputs(held: Node): Node[] {
    if (!this.isStruct) return [held];
    const get = (held as unknown as { get(member: string): Node }).get.bind(held);
    return Array.from({ length: this.outputCount }, (_, index) => get(memberName(index)));
  }

  /** The body run with its parameters, and the leaves it gives back. */
  private output(body: BodyEmitter, inputs: readonly Node[]): Node[] {
    const names = new Map<string, Value>();
    const writtenLeaves: Node[] = [];
    const given = splitLeaves(
      inputs,
      this.parameters.filter(({ argument }) => argument.qualifier !== 'out')
    );
    let next = 0;
    for (const { argument } of this.parameters) {
      const size = argument.arraySize ?? 0;
      if (argument.qualifier === 'out') {
        const variables = variablesWithLeaves(argument.type, size, this.structOf);
        names.set(argument.name, variables.value);
        writtenLeaves.push(...variables.leaves);
        continue;
      }
      const leaves = given[next++]!;
      if (isTextureArgument(argument.type)) {
        names.set(argument.name, samplerParameter(this.fixed.get(argument.name)!, leaves));
        continue;
      }
      if (this.fixed.has(argument.name)) {
        names.set(argument.name, this.fixed.get(argument.name)!);
        continue;
      }
      const value = valueOfLeaves(argument.type, size, this.structOf, leaves);
      names.set(argument.name, this.parameterValue(argument, value, writtenLeaves));
    }
    const result = body(this.tree, names);
    const definition = this.tree.lowered;
    const resultLeaves =
      result === undefined
        ? []
        : this.leavesOfValue(result, definition.returnType, definition.returnArraySize ?? 0);
    return [...resultLeaves, ...writtenLeaves];
  }

  /** An `inout` parameter gets new variables, and an `in` one the value `parameterValue` gives. */
  private parameterValue(argument: Argument, given: Value, writtenLeaves: Node[]): Value {
    if (argument.qualifier !== 'inout')
      return parameterValue(argument, given, this.tree.written, this.structOf);
    const variables = variablesWithLeaves(argument.type, argument.arraySize ?? 0, this.structOf);
    copyInto(variables.value, given);
    writtenLeaves.push(...variables.leaves);
    return variables.value;
  }

  /** The leaves of a value: the value itself, or a copy of its parts. */
  private leavesOfValue(value: Value, type: string, arraySize: number): Node[] {
    if (arraySize === 0 && !this.structOf(type)) return [value as Node];
    return leavesOf(value, type, arraySize, this.structOf);
  }
}

/** An unwritten argument is read from its node, as Godot reads its parameter: a `Var` would fold apart. */
export function parameterValue(
  argument: Argument,
  given: Value,
  written: ReadonlySet<string>,
  structOf: StructOf
): Value {
  return written.has(argument.name)
    ? variablesOf(given, argument.type, argument.arraySize ?? 0, structOf)
    : given;
}

/** A sampler, or a template's texture that a call combines with a sampler: GLSL passes both as opaque. */
const isTextureArgument = (type: string) => isSamplerType(type) || isTextureType(type);

/** The value each sampler argument is given, by name. */
function samplerArguments(
  parameters: readonly Argument[],
  args: readonly (Value | undefined)[]
): ReadonlyMap<string, Value> {
  return new Map(
    parameters.flatMap((argument, index) =>
      isTextureArgument(argument.type) ? [[argument.name, args[index]!] as const] : []
    )
  );
}

/** The `in` arguments a body never writes that a call gives a uniform view, by name: no copy per call. */
function viewArguments(tree: EmittedTree, args: readonly (Value | undefined)[]): ReadonlyMap<string, Value> {
  return new Map(
    tree.lowered.arguments.flatMap((argument, index) => {
      const given = args[index];
      const isReadInPlace =
        argument.qualifier === 'in' &&
        !tree.written.has(argument.name) &&
        given !== undefined &&
        uniformViewId(given) !== undefined;
      return isReadInPlace ? [[argument.name, given] as const] : [];
    })
  );
}

/** A choice's index reaches the function as an `int` parameter: the caller's index is out of its scope. */
const samplerLeafTypes = (value: Value): string[] => (value instanceof SamplerChoice ? ['int'] : []);

const samplerLeaves = (value: Value): Node[] => (value instanceof SamplerChoice ? [value.index] : []);

/** The value a sampler parameter reads in the body: a choice picks by the index parameter. */
function samplerParameter(given: Value, leaves: readonly Node[]): Value {
  if (!(given instanceof SamplerChoice)) return given;
  return new SamplerChoice(given.elements, leaves[0]!) as unknown as Value;
}

/** The ids of the texture nodes a sampler value holds: one, one per array element, or a choice of them. */
function samplerKey(value: Value): string {
  if (value instanceof SamplerChoice) return `${value.elements.map((element) => element.id).join('|')}@`;
  if (!isArrayValue(value)) return String((value as Node).id);
  return Array.from({ length: value.count }, (_, index) => samplerKey(value.element(index))).join(',');
}

/** `leaves` cut into the leaves of each of `parameters`, in order. */
function splitLeaves(leaves: readonly Node[], parameters: readonly Parameter[]): Node[][] {
  let next = 0;
  return parameters.map(({ leafCount }) => leaves.slice(next, (next += leafCount)));
}

/** The return type of a function that gives back nothing: TSL drops the text of a `void` call. */
const UNREAD_TYPE = 'int';

const memberName = (index: number) => `m${index}`;

const membersOf = (types: readonly string[]) =>
  Object.fromEntries(types.map((type, index) => [memberName(index), type]));
