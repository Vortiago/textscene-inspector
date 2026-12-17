import type { CallNode, FunctionNode, Statement } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { asWritten, GlslangFolding } from '../../language/glslangFolding.js';
import { bindConstantReads, bindReads, type ConstantScope } from '../../language/constantReads.js';
import { NameScope } from '../../language/nameScope.js';
import { everyExpressionIn, isCall, someIn } from '../../language/treeWalk.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import type { GlobalNode, InterfaceBlockNode, TemplateStageNode } from '../../template/templateTree.js';
import { ComputeDispatchError } from '../checkDispatch.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { hasLayout } from '../../template/layoutEntries.js';
import {
  computeProgram,
  specialisedWorkgroupSize,
  structsOf,
  type ComputeProgram,
} from '../computeProgram.js';
import { isBarrier } from './calls.js';
import { ExpressionCompiler } from './expressions.js';
import { WriteFinder } from '../../template/compute/sideEffects.js';
import { step, type Frame, type RunState } from './frame.js';
import { zeroCopierFor, type ZeroCopier } from './meteredValues.js';
import { convertedLane, type Value } from './lanes.js';
import type { BoundPlace, Evaluate } from './places.js';
import type { Binding, Scope } from './scope.js';
import { specialisedStage } from './specialisedStage.js';
import { FLOW, StatementCompiler, stepsOf, type Flow, type Execute, type Steps } from './statements.js';
import type { StructOf } from './values.js';
import {
  LaneBudget,
  KEPT_LOCAL_LANES_AT_MOST,
  PRIVATE_LANES_AT_MOST,
  SHARED_LANES_AT_MOST,
  ARRAY_LANES,
  WAITING_WORKGROUP_LANES_AT_MOST,
} from './valueBudget.js';

/** A user function, compiled: how a call enters it and runs its body. */
export interface CompiledFunction {
  readonly parameterSlots: readonly number[];
  /** What an `out` parameter holds before the function writes it: GLSL leaves it undefined. */
  /** The zero an `out` parameter starts at, or nothing for an opaque one. */
  readonly parameterZeros: readonly (ZeroCopier | undefined)[];
  /** The locals of one call, which the caller fills at `parameterSlots`. */
  newLocals(): Value[];
  /** Counts the call against the step budget, and gives the callee's frame over `locals`. */
  enter(caller: Frame, locals: Value[]): Frame;
  /** Counts the call alone, for a frame that serves each call of the function in turn. */
  count(caller: Frame): void;
  run(frame: Frame): void;
  steps(frame: Frame): Generator<void, Flow>;
}

/** A resource a name stands for that a function takes as an argument: an image, a texture or a sampler. */
export type OpaqueBinding = Extract<Binding, { kind: 'image' | 'sampler' }>;

/** A resource an argument names, with the element it selects where it is an element of an image array. */
export interface OpaqueArgument {
  readonly binding: OpaqueBinding;
  readonly element?: Evaluate;
}

/** The resource each argument names, or nothing for a value. */
export type OpaqueArguments = readonly (OpaqueArgument | undefined)[];

/** One compilation of a function per set of opaque arguments, as GLSL passes no opaque value. */
const calleeKey = (name: string, opaque: OpaqueArguments) =>
  opaque.some((argument) => argument !== undefined)
    ? `${name}(${opaque.map((argument) => (argument ? `${argument.binding.resource}${argument.element ? '[]' : ''}` : '')).join(',')})`
    : name;

/** What a parameter given `argument` stands for: the element it selects is read from the parameter's slot. */
const parameterBinding = ({ binding, element }: OpaqueArgument, slot: number): Binding =>
  element ? { kind: 'image', resource: binding.resource, elementSlot: slot } : binding;

/** What expressions and statements need from the program around them. */
export interface ProgramContext {
  readonly structOf: StructOf;
  /** glslang's folds of constant expressions, which reach the device as constants. */
  readonly folding: GlslangFolding;
  readonly writes: WriteFinder;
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
  private readonly stage: TemplateStageNode;
  readonly memory: Pick<ComputeProgram, 'resources' | 'pushConstant'>;
  readonly folding = new GlslangFolding(asWritten);
  readonly writes = new WriteFinder();
  /** The folded lanes of each `const` global that glslang folds; written only by `declareGlobal`. */
  private readonly constantGlobals: ConstantScope = new NameScope();
  readonly workgroupSize: readonly [number, number, number];
  /** The shared variables a workgroup starts with, each a fresh copy. */
  private readonly sharedZeros: ZeroCopier[] = [];
  readonly main: CompiledFunction;
  readonly mainWaits: boolean;
  private readonly scope: Scope = new NameScope();
  private readonly functionNodes = new Map<string, FunctionNode>();
  private readonly resourceIndexes: ReadonlyMap<string, number>;
  private readonly specializationIds: ReadonlyMap<string, number>;
  private readonly functions = new Map<string, CompiledFunction>();
  private readonly waiting = new Set<string>();
  private readonly globalInits: { index: number; value: Evaluate | undefined; zero: ZeroCopier }[] = [];
  private globalCount = 0;
  private readonly globalLanes = new LaneBudget(PRIVATE_LANES_AT_MOST, 'the globals');
  private readonly sharedLanes = new LaneBudget(SHARED_LANES_AT_MOST, 'the shared memory');
  private readonly keptLocalLanes = new LaneBudget(KEPT_LOCAL_LANES_AT_MOST, 'the locals of every function');
  /** The lanes of the locals of main and of every function that waits: they stay live across a barrier. */
  private waitingLocalLanes = 0;
  private waitingLocalArrays = 0;

  constructor(
    readonly program: ComputeProgram,
    private readonly specialization: SpecializationValues,
    /** Compiles statements that record into the traced invocation's trace. */
    private readonly isTraced = false
  ) {
    this.resourceIndexes = new Map(program.resources.map((resource) => [resource.name, resource.index]));
    this.specializationIds = new Map(program.specializationConstants.map(({ name, id }) => [name, id]));
    this.stage = specialisedStage(program, specialization);
    // A block array sized by a specialisation constant has the dispatch's count, so its layout does too.
    this.memory = this.stage === program.stage ? program : computeProgram(program.path, this.stage);
    this.structOf = structsOf(this.stage);
    for (const name of COMPUTE_BUILT_INS) this.scope.declare(name, { kind: 'built-in', name });
    this.workgroupSize = specialisedWorkgroupSize(program, (id) => specialization.get(id));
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
    const args = compiler.callArguments(node);
    return function* (frame) {
      const bound: BoundPlace[] = [];
      const callee = target.enter(frame, args.locals(frame, bound));
      yield* target.steps(callee);
      args.writeBack(callee, bound);
      return FLOW.Next;
    };
  }

  /** The lanes of the zero values this compilation keeps to copy its globals, shared values and locals. */
  get keptLanes(): number {
    return this.globalLanes.heldLanes + this.sharedLanes.heldLanes + this.keptLocalLanes.heldLanes;
  }

  /** Throws when the invocations of one workgroup that waits, or is traced, would hold too many lanes. */
  checkWorkgroupLanes(): void {
    const invocations = this.workgroupSize.reduce((product, size) => product * size, 1);
    const arrays = this.globalLanes.arrays + this.waitingLocalArrays;
    const lanes = this.globalLanes.total + this.waitingLocalLanes + arrays * ARRAY_LANES;
    if (invocations * lanes > WAITING_WORKGROUP_LANES_AT_MOST)
      throw new ComputeDispatchError([
        `a workgroup of ${invocations} invocations of ${lanes} lanes, ${arrays} arrays among them: expected at most ${WAITING_WORKGROUP_LANES_AT_MOST} lanes, found ${invocations * lanes}`,
      ]);
  }

  /** Each invocation's private globals, their initialisers run in the invocation (GLSL 4.60, 4.3). */
  initialGlobals(frame: Frame): void {
    // Zeros first: an initialiser may call a function that reads a global initialised after it.
    for (const { index, zero } of this.globalInits) frame.invocation.globals[index] = zero(frame.run);
    for (const { index, value } of this.globalInits)
      if (value) frame.invocation.globals[index] = value(frame);
  }

  /** The shared variables of a new workgroup. */
  newShared(run: RunState): Value[] {
    return this.sharedZeros.map((zero) => zero(run));
  }

  private declareStage(): void {
    for (const declaration of this.stage.declarations)
      if (declaration.kind === 'function') this.functionNodes.set(declaration.name, declaration);
    const compiler = new ExpressionCompiler(this, this.scope, { count: 0, budget: this.globalLanes });
    const initialisers: (() => void)[] = [];
    for (const declaration of this.stage.declarations) {
      switch (declaration.kind) {
        case 'interface block':
          this.declareBlock(declaration);
          break;
        case 'global':
          this.declareGlobal(declaration, compiler, initialisers);
          break;
        default:
          break;
      }
    }
    // After every declaration: a called function's body may read a global its initialiser precedes.
    for (const compile of initialisers) compile();
  }

  /** The index of the program's resource that the declaration `name` makes. */
  private resourceOf(name: string): number {
    return this.resourceIndexes.get(name)!;
  }

  private declareBlock(block: InterfaceBlockNode): void {
    const isPushConstant = hasLayout(block.qualifiers, 'push_constant');
    const name = block.instanceName ?? block.blockName;
    // The push constant block is the memory after the program's resources.
    const resource = isPushConstant ? this.program.resources.length : this.resourceOf(name);
    const layout = isPushConstant
      ? this.memory.pushConstant!.layout
      : this.memory.resources[resource]!.layout!;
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
    initialisers: (() => void)[]
  ): void {
    const { words } = global.qualifiers;
    const isUniform = words.includes('uniform');
    const isShared = words.includes('shared');
    const isConstant = words.includes('const');
    for (const declarator of global.declarators) {
      const { name, arraySize, value } = declarator;
      if (isUniform) {
        this.scope.declare(name, {
          kind: global.type === 'sampler' ? 'sampler' : 'image',
          resource: this.resourceOf(name),
        });
      } else if (isShared) {
        this.sharedLanes.add(name, global.type, arraySize, this.structOf, declarator.position);
        this.scope.declare(name, { kind: 'shared', slot: this.sharedZeros.length });
        this.sharedZeros.push(this.zeroCopierOf(global.type, arraySize, declarator.position));
      } else if (isConstant) {
        this.foldConstantGlobal(global, declarator);
        this.scope.declare(name, {
          kind: 'constant',
          value: this.constantOf(global, name, value && compiler.expression(value)),
        });
      } else {
        this.globalLanes.add(name, global.type, arraySize, this.structOf, declarator.position);
        const index = this.globalCount++;
        const init = {
          index,
          value: undefined as Evaluate | undefined,
          zero: this.zeroCopierOf(global.type, arraySize, declarator.position),
        };
        this.globalInits.push(init);
        if (value) initialisers.push(() => (init.value = compiler.owned(value)));
        this.scope.declare(name, { kind: 'global', slot: index });
      }
    }
  }

  private zeroCopierOf(type: string, arraySize: number | undefined, position: SourcePosition): ZeroCopier {
    return zeroCopierFor(type, arraySize, this.structOf, position);
  }

  /** A `const` global's value, a specialisation constant's from the dispatch where it gives one. */
  private constantOf(global: GlobalNode, name: string, value: Evaluate | undefined): Value {
    const id = this.specializationIds.get(name);
    const given = id === undefined ? undefined : this.specialization.get(id);
    const shape = glslShapeOf(global.type);
    if (given !== undefined && shape)
      return convertedLane(typeof given === 'boolean' ? 'bool' : shape.scalar, shape.scalar, given);
    if (!value)
      throw new ComputeRefusal('compile error', 'expected a value for a const global', global.position);
    const run = { workgroupSize: this.workgroupSize };
    const frame = { locals: [], shared: [], invocation: undefined, run } as unknown as Frame;
    return value(frame);
  }

  /** Marks each function that reaches a barrier, walking callers back from each one that calls a barrier. */
  private findWaitingFunctions(): void {
    const callers = new Map<string, string[]>();
    const pending: string[] = [];
    for (const [name, node] of this.functionNodes)
      for (const call of everyExpressionIn(node.body)) {
        if (!isCall(call)) continue;
        if (isBarrier(call.function)) pending.push(name);
        else if (callers.has(call.function)) callers.get(call.function)!.push(name);
        else callers.set(call.function, [name]);
      }
    while (pending.length) {
      const name = pending.pop()!;
      if (this.waiting.has(name)) continue;
      this.waiting.add(name);
      pending.push(...(callers.get(name) ?? []));
    }
  }

  private waits = (statement: Statement): boolean =>
    someIn(
      everyExpressionIn(blockOf(statement)),
      (node) => isCall(node) && (isBarrier(node.function) || this.waiting.has(node.function))
    );

  /** A `constant_id` constant takes the dispatch's value, so glslang folds no read of it. */
  private foldConstantGlobal(
    global: GlobalNode,
    { name, arraySize, value }: GlobalNode['declarators'][number]
  ): void {
    const isFolded = value && arraySize === undefined && !hasLayout(global.qualifiers, 'constant_id');
    if (isFolded) bindReads(value, this.constantGlobals, this.folding);
    this.constantGlobals.declare(name, isFolded ? this.folding.lanesOf(value) : undefined);
  }

  private compileFunction(node: FunctionNode, key: string, opaque: OpaqueArguments): CompiledFunction {
    const globalLanes = this.globalLanes.total;
    const budget = new LaneBudget(
      PRIVATE_LANES_AT_MOST,
      `the locals of ${node.name}`,
      globalLanes,
      this.keptLocalLanes
    );
    const slots = { count: 0, budget };
    const compiler = new ExpressionCompiler(this, this.scope.child(), slots);
    const parameterSlots = node.arguments.map((argument, index) => {
      const slot = slots.count++;
      const passed = opaque[index];
      compiler.scope.declare(
        argument.name,
        passed ? parameterBinding(passed, slot) : { kind: 'local', slot }
      );
      return slot;
    });
    const parameterZeros = node.arguments.map((argument, index) => {
      if (opaque[index] !== undefined) return undefined;
      budget.add(argument.name, argument.type, argument.arraySize, this.structOf, node.position);
      return zeroCopierFor(argument.type, argument.arraySize, this.structOf, argument.position);
    });
    const outer = this.constantGlobals.child();
    for (const { name } of node.arguments) outer.declare(name, undefined);
    bindConstantReads(node.body, this.folding, outer);
    const statements = new StatementCompiler(compiler, this.waits, this.isTraced);
    const isWaiting = this.waiting.has(node.name);
    const compiled: { run?: Execute; steps?: Steps } = {};
    const fn: CompiledFunction = {
      parameterSlots,
      parameterZeros,
      newLocals: () => new Array<Value>(slots.count),
      enter: (caller, locals) => {
        step(caller, node.position);
        return { locals, invocation: caller.invocation, shared: caller.shared, run: caller.run };
      },
      count: (caller) => step(caller, node.position),
      run: (frame) => void compiled.run!(frame),
      steps: (frame) => compiled.steps!(frame),
    };
    this.functions.set(key, fn);
    const body = statements.block(node.body.statements);
    if (isWaiting || node.name === 'main') {
      this.waitingLocalLanes += budget.total - globalLanes;
      this.waitingLocalArrays += budget.arrays;
    }
    if (isWaiting) compiled.steps = stepsOf(body);
    else compiled.run = body.run;
    return fn;
  }
}
