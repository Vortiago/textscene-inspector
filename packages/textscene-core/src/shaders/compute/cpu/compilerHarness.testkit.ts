import { NameScope } from '../../language/nameScope.js';
import type { FunctionNode, Statement } from '../../language/shaderTree.js';
import { compileComputeStage } from '../compileCompute.js';
import type { ComputeProgram, ComputeResource } from '../computeProgram.js';
import { CompiledProgram } from './compiledProgram.js';
import { ExpressionCompiler } from './expressions.js';
import type { Frame, RunState } from './frame.js';
import type { Value } from './lanes.js';
import type { BoundImage, SamplerSettings } from './images.js';
import { BoundMemory } from './memory.js';
import type { Binding, Scope } from './scope.js';
import { StatementCompiler } from './statements.js';
import { LaneBudget } from './valueBudget.js';

const COMPUTE_BUILT_INS = [
  'gl_GlobalInvocationID',
  'gl_LocalInvocationID',
  'gl_WorkGroupID',
  'gl_LocalInvocationIndex',
  'gl_NumWorkGroups',
  'gl_WorkGroupSize',
];

/** The lanes a harness's locals may hold, past any test shader. */
const LANES_AT_MOST = 2 ** 20;

/** The bytes of a buffer no test sizes: four words of the result buffer, doubled. */
const DEFAULT_BUFFER_BYTES = 32;

/** The steps a harness's run may take unless a test sets a limit: past any test shader. */
const STEPS_AT_MOST = 2 ** 20;

/** What a name stands for where a resource is declared: a buffer's memory, a sampler or an image. */
function bindingOf(resource: ComputeResource): Binding {
  if (resource.layout) return { kind: 'memory', resource: resource.index, offset: 0, type: resource.layout };
  return { kind: resource.kind === 'sampler' ? 'sampler' : 'image', resource: resource.index };
}

/** A `uint values[8]` buffer, `result`, at binding 0: the place a test shader writes what it computes. */
export const RESULT_BUFFER =
  'layout(set = 0, binding = 0, std430) buffer Results { uint values[8]; } result;';

/** A compute stage of one invocation: `declarations`, then `main` running `body`. */
export const stageOf = (declarations: string, body: string) => `#version 450
layout(local_size_x = 1) in;
${declarations}
void main() {
${body}
}
`;

/** A stage compiled to its program, which the tests below compile expressions and statements of. */
export interface CompilerHarness {
  readonly program: ComputeProgram;
  readonly compiled: CompiledProgram;
  readonly expressions: ExpressionCompiler;
  readonly statements: StatementCompiler;
  readonly main: FunctionNode;
  readonly frame: Frame;
  /** The statements of `main`, in order, as the parser built them. */
  readonly mainStatements: readonly Statement[];
  /** The statements of the function `name`, which no call compiles unless `main` reaches it. */
  statementsOf(name: string): readonly Statement[];
  /** The bytes of each buffer after the frame has run, in the order the program lists its resources. */
  bytesOf(resource: number): ArrayBuffer;
  /** Declares a local the frame holds `value` in, as a declaration in `main` would. */
  declareLocal(name: string, value: Value): void;
}

/** What a harness binds, by the index of each resource in the program. */
export interface HarnessBindings {
  /** The bytes of each buffer, which start as zero: 32 where a buffer has no entry. */
  readonly bufferBytes?: readonly number[];
  readonly images?: readonly (readonly BoundImage[])[];
  readonly samplers?: readonly SamplerSettings[];
  /** A run stops past this many steps. */
  readonly stepLimit?: number;
}

/** Compiles `text`, which declares a `main` and its resources, and binds what `bindings` give. */
export function harnessOf(
  text: string,
  { bufferBytes = [], images = [], samplers = [], stepLimit = STEPS_AT_MOST }: HarnessBindings = {}
): CompilerHarness {
  const { program, refusal } = compileComputeStage({ path: 'harness.glsl', text });
  if (!program) throw new Error(refusal.message);
  const compiled = new CompiledProgram(program, new Map());
  const scope: Scope = new NameScope<Binding>();
  for (const name of COMPUTE_BUILT_INS) scope.declare(name, { kind: 'built-in', name });
  for (const resource of program.resources) scope.declare(resource.name, bindingOf(resource));
  const slots = { count: 0, budget: new LaneBudget(LANES_AT_MOST, 'the harness') };
  const expressions = new ExpressionCompiler(compiled, scope, slots);
  const memories = program.resources.map(
    (resource) => new BoundMemory(new ArrayBuffer(bufferBytes[resource.index] ?? DEFAULT_BUFFER_BYTES))
  );
  const run: RunState = {
    memories: [...memories, new BoundMemory(new ArrayBuffer(0))],
    images: program.resources.map((resource) => images[resource.index]),
    samplers: program.resources.map((resource) => samplers[resource.index]),
    groupCount: [1, 1, 1],
    workgroupSize: [1, 1, 1],
    steps: 0,
    stepLimit,
    invalidAccesses: 0,
    traceLanes: 0,
  };
  const frame: Frame = {
    locals: [],
    invocation: { globalId: [0, 0, 0], localId: [0, 0, 0], groupId: [0, 0, 0], localIndex: 0, globals: [] },
    shared: [],
    run,
  };
  const functionNamed = (name: string) =>
    program.stage.declarations.find(
      (declaration): declaration is FunctionNode =>
        declaration.kind === 'function' && declaration.name === name
    )!;
  const main = functionNamed('main');
  return {
    program,
    compiled,
    expressions,
    statements: new StatementCompiler(expressions, () => false, false),
    main,
    frame,
    mainStatements: main.body.statements,
    statementsOf: (name) => functionNamed(name).body.statements,
    bytesOf: (resource) => memories[resource]!.bytes,
    declareLocal(name, value) {
      const slot = slots.count++;
      scope.declare(name, { kind: 'local', slot });
      frame.locals[slot] = value;
    },
  };
}
