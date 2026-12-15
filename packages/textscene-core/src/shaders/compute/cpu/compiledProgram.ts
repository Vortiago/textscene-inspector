import type { CallNode, FunctionNode, Statement } from '../../language/shaderTree.js';
import { asWritten, GlslangFolding } from '../../language/glslangFolding.js';
import { everyExpressionIn, isCall, someIn } from '../../language/treeWalk.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import type { GlobalNode, InterfaceBlockNode } from '../../template/templateTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { structsOf, type ComputeProgram } from '../computeProgram.js';
import { isBarrier } from './calls.js';
import { ExpressionCompiler } from './expressions.js';
import { step, type Frame, type Invocation, type RunState } from './frame.js';
import { convertedLane, type Value } from './lanes.js';
import type { Evaluate } from './places.js';
import { Scope, type Binding } from './scope.js';
import { FLOW, StatementCompiler, type Flow, type Execute, type Steps } from './statements.js';
import { cloned, zeroValue, type StructOf } from './values.js';

/** A user function, compiled: how a call enters it and runs its body. */
export interface CompiledFunction {
  readonly parameterSlots: readonly number[];
  /** What an `out` parameter holds before the function writes it: GLSL leaves it undefined. */
  readonly parameterZeros: readonly Value[];
  enter(caller: Frame, args: readonly Value[]): Frame;
  run(frame: Frame): void;
  steps(frame: Frame): Generator<void, Flow>;
}

/** A resource a name stands for that a function takes as an argument: an image, a texture or a sampler. */
export type OpaqueBinding = Extract<Binding, { kind: 'image' | 'sampler' }>;

/** The resource each argument names, or nothing for a value. */
export type OpaqueArguments = readonly (OpaqueBinding | undefined)[];

/** One compilation of a function per set of opaque arguments, as GLSL passes no opaque value. */
const calleeKey = (name: string, opaque: OpaqueArguments) =>
  opaque.some((binding) => binding !== undefined)
    ? `${name}(${opaque.map((binding) => binding?.resource ?? '').join(',')})`
    : name;

/** What expressions and statements need from the program around them. */
export interface ProgramContext {
  readonly structOf: StructOf;
  /** glslang's folds of constant expressions, which reach the device as constants. */
  readonly folding: GlslangFolding;
  /** `name` compiled for the resource each opaque argument names; nothing for a built-in. */
  functionNamed(name: string, opaque?: OpaqueArguments): CompiledFunction | undefined;
  /** Whether the function waits at a barrier, directly or in a function it calls. */
  hasBarrier(name: string): boolean;
  /** A call statement of a function that waits. */
  steppedCall(node: CallNode, compiler: ExpressionCompiler): Steps;
}

const COMPUTE_BUILT_INS = [
  'gl_GlobalInvocationID',
  'gl_LocalInvocationID',
  'gl_WorkGroupID',
  'gl_LocalInvocationIndex',
  'gl_NumWorkGroups',
  'gl_WorkGroupSize',
];

const blockOf = (statement: Statement) => ({
  kind: 'block' as const,
  statements: [statement],
  position: statement.position,
});

/** The values of a dispatch's specialisation constants, by id. */
export type SpecializationValues = ReadonlyMap<number, number | boolean>;

/** A program compiled for one set of specialisation values: its entry, its memory and its workgroup. */
export class CompiledProgram implements ProgramContext {
  readonly structOf: StructOf;
  readonly folding = new GlslangFolding(asWritten);
  readonly workgroupSize: readonly [number, number, number];
  /** The shared variables a workgroup starts with. */
  readonly sharedZeros: Value[] = [];
  readonly main: CompiledFunction;
  readonly mainWaits: boolean;
  private readonly scope = new Scope();
  private readonly functionNodes = new Map<string, FunctionNode>();
  private readonly functions = new Map<string, CompiledFunction>();
  private readonly waiting = new Set<string>();
  private readonly globalInits: { index: number; value: Evaluate | undefined; zero: Value }[] = [];
  private globalCount = 0;

  constructor(
    readonly program: ComputeProgram,
    private readonly specialization: SpecializationValues,
    /** Compiles statements that record into the traced invocation's trace. */
    private readonly isTraced = false
  ) {
    this.structOf = structsOf(program.stage);
    for (const name of COMPUTE_BUILT_INS) this.scope.declare(name, { kind: 'built-in', name });
    this.workgroupSize = program.workgroupSize.map((size, axis) => {
      const id = program.workgroupSizeIds[axis];
      const value = id === undefined ? undefined : specialization.get(id);
      return value === undefined ? size : Number(value);
    }) as [number, number, number];
    this.declareStage();
    this.findWaitingFunctions();
    const main = this.functionNodes.get('main');
    if (!main)
      throw new ComputeRefusal('compile error', 'Missing entry point function: main', {
        file: program.path,
        line: 1,
        column: 1,
      });
    this.main = this.functionNamed('main')!;
    this.mainWaits = this.waiting.has('main');
  }

  functionNamed(name: string, opaque: OpaqueArguments = []): CompiledFunction | undefined {
    const key = calleeKey(name, opaque);
    const compiled = this.functions.get(key);
    if (compiled) return compiled;
    const node = this.functionNodes.get(name);
    return node && this.compileFunction(node, key, opaque);
  }

  hasBarrier(name: string): boolean {
    return this.waiting.has(name);
  }

  steppedCall(node: CallNode, compiler: ExpressionCompiler): Steps {
    const target = compiler.calleeOf(node)!;
    const { args, writeBack } = compiler.callArguments(node);
    return function* (frame) {
      const callee = target.enter(frame, args(frame));
      yield* target.steps(callee);
      writeBack(frame, callee);
      return FLOW.Next;
    };
  }

  /** Each invocation's private globals, their initialisers run in the invocation (GLSL 4.60, 4.3). */
  initialGlobals(invocation: Invocation, shared: Value[], run: RunState): void {
    const frame: Frame = { locals: [], invocation, shared, run };
    for (const { index, value, zero } of this.globalInits)
      invocation.globals[index] = value ? cloned(value(frame)) : cloned(zero);
  }

  private declareStage(): void {
    const resourceIndex = new Map(
      this.program.resources.map((resource, index) => [
        `${resource.set}:${resource.binding}:${resource.name}`,
        index,
      ])
    );
    const compiler = new ExpressionCompiler(this, this.scope, { count: 0 });
    for (const declaration of this.program.stage.declarations) {
      switch (declaration.kind) {
        case 'function':
          this.functionNodes.set(declaration.name, declaration);
          break;
        case 'interface block':
          this.declareBlock(declaration, resourceIndex);
          break;
        case 'global':
          this.declareGlobal(declaration, compiler, resourceIndex);
          break;
        default:
          break;
      }
    }
  }

  private resourceOf(
    name: string,
    qualifiers: GlobalNode['qualifiers'],
    resourceIndex: Map<string, number>
  ): number {
    const number = (key: string) => {
      const value = qualifiers.layout.find((entry) => entry.name === key)?.value;
      return value?.kind === 'constant' ? Number(value.values[0]) : 0;
    };
    return resourceIndex.get(`${number('set')}:${number('binding')}:${name}`)!;
  }

  private declareBlock(block: InterfaceBlockNode, resourceIndex: Map<string, number>): void {
    const isPushConstant = block.qualifiers.layout.some((entry) => entry.name === 'push_constant');
    const name = block.instanceName ?? block.blockName;
    // The push constant block is the memory after the program's resources.
    const resource = isPushConstant
      ? this.program.resources.length
      : this.resourceOf(name, block.qualifiers, resourceIndex);
    const layout = isPushConstant
      ? this.program.pushConstant!.layout
      : this.program.resources[resource]!.layout!;
    if (block.instanceName) {
      this.scope.declare(block.instanceName, { kind: 'memory', resource, offset: 0, type: layout });
      return;
    }
    for (const member of layout.members)
      this.scope.declare(member.name, { kind: 'memory', resource, offset: member.offset, type: member.type });
  }

  private declareGlobal(
    global: GlobalNode,
    compiler: ExpressionCompiler,
    resourceIndex: Map<string, number>
  ): void {
    const { words } = global.qualifiers;
    for (const declarator of global.declarators) {
      const { name, arraySize, value } = declarator;
      if (words.includes('uniform')) {
        this.scope.declare(name, {
          kind: global.type === 'sampler' ? 'sampler' : 'image',
          resource: this.resourceOf(name, global.qualifiers, resourceIndex),
        });
      } else if (words.includes('shared')) {
        this.scope.declare(name, { kind: 'shared', index: this.sharedZeros.length });
        this.sharedZeros.push(zeroValue(global.type, arraySize, this.structOf));
      } else if (words.includes('const')) {
        this.scope.declare(name, {
          kind: 'constant',
          value: this.constantOf(global, value && compiler.expression(value)),
        });
      } else {
        const index = this.globalCount++;
        this.globalInits.push({
          index,
          value: value && compiler.expression(value),
          zero: zeroValue(global.type, arraySize, this.structOf),
        });
        this.scope.declare(name, { kind: 'global', index });
      }
    }
  }

  /** A `const` global's value, a specialisation constant's from the dispatch where it gives one. */
  private constantOf(global: GlobalNode, value: Evaluate | undefined): Value {
    const idEntry = global.qualifiers.layout.find((entry) => entry.name === 'constant_id')?.value;
    const id = idEntry?.kind === 'constant' ? Number(idEntry.values[0]) : undefined;
    const given = id === undefined ? undefined : this.specialization.get(id);
    const shape = glslShapeOf(global.type);
    if (given !== undefined && shape)
      return convertedLane(typeof given === 'boolean' ? 'bool' : shape.scalar, shape.scalar, given);
    if (!value)
      throw new ComputeRefusal('compile error', 'expected a value for a const global', global.position);
    const frame = { locals: [], shared: [], invocation: undefined, run: undefined } as unknown as Frame;
    return value(frame);
  }

  private findWaitingFunctions(): void {
    const calls = new Map<string, string[]>();
    for (const [name, node] of this.functionNodes)
      calls.set(
        name,
        [...everyExpressionIn(node.body)].filter(isCall).map((call) => call.function)
      );
    let isGrowing = true;
    while (isGrowing) {
      isGrowing = false;
      for (const [name, called] of calls)
        if (
          !this.waiting.has(name) &&
          called.some((callee) => isBarrier(callee) || this.waiting.has(callee))
        ) {
          this.waiting.add(name);
          isGrowing = true;
        }
    }
  }

  private waits = (statement: Statement): boolean =>
    someIn(
      everyExpressionIn(blockOf(statement)),
      (node) => isCall(node) && (isBarrier(node.function) || this.waiting.has(node.function))
    );

  private compileFunction(node: FunctionNode, key: string, opaque: OpaqueArguments): CompiledFunction {
    const slots = { count: 0 };
    const compiler = new ExpressionCompiler(this, this.scope.child(), slots);
    const parameterSlots = node.arguments.map((argument, index) => {
      const slot = slots.count++;
      compiler.scope.declare(argument.name, opaque[index] ?? { kind: 'local', slot });
      return slot;
    });
    const parameterZeros = node.arguments.map((argument, index) =>
      opaque[index] === undefined ? zeroValue(argument.type, argument.arraySize, this.structOf) : 0
    );
    const statements = new StatementCompiler(compiler, this.waits, this.isTraced);
    const isWaiting = this.waiting.has(node.name);
    const compiled: { run?: Execute; steps?: Steps } = {};
    const fn: CompiledFunction = {
      parameterSlots,
      parameterZeros,
      enter: (caller, args) => {
        step(caller, node.position);
        const locals = new Array<Value>(slots.count);
        parameterSlots.forEach((slot, index) => (locals[slot] = args[index]!));
        return { locals, invocation: caller.invocation, shared: caller.shared, run: caller.run };
      },
      run: (frame) => void compiled.run!(frame),
      steps: (frame) => compiled.steps!(frame),
    };
    this.functions.set(key, fn);
    if (isWaiting) compiled.steps = statements.steppedBlock(node.body.statements);
    else compiled.run = statements.block(node.body.statements);
    return fn;
  }
}
