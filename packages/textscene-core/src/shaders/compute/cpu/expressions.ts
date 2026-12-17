import { spendCompileWork } from '../../language/compileWork.js';
import type { CallNode, Expression, OperatorNode } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { producesFreshValue } from '../../language/operators.js';
import { everyExpression, fixedArraySizeOf, hasArraySize, someIn } from '../../language/treeWalk.js';
import { glslShapeOf, laneCountOf } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { compileBuiltInCall, isBarrier } from './calls.js';
import { construction } from './constructors.js';
import { spendSteps, type Frame } from './frame.js';
import { convertedLane, type Value } from './lanes.js';
import { binaryOperation, stepped, unaryOperation } from './operators.js';
import {
  placeOf,
  runtimeArrayLength,
  temporaryRead,
  type BoundPlace,
  type Evaluate,
  type Place,
  type PlaceContext,
} from './places.js';
import type { CompiledFunction, OpaqueArgument, OpaqueArguments, ProgramContext } from './compiledProgram.js';
import type { Binding, Scope } from './scope.js';
import { copied } from './meteredValues.js';
import { walkStepsOf, type LaneBudget } from './valueBudget.js';

const unsupported = (reason: string, position: SourcePosition): never => {
  throw new ComputeRefusal('unsupported', reason, position);
};

/** The callee's locals of one call with its parameters in them, and the write of `out` and `inout` back. */
export interface CallArguments {
  readonly hasOutputs: boolean;
  /** Evaluates the arguments in order; `bound` collects the places of the `out` and `inout` ones. */
  locals(frame: Frame, bound: BoundPlace[]): Value[];
  writeBack(callee: Frame, bound: readonly BoundPlace[]): void;
}

type ArgumentFill = (frame: Frame, locals: Value[], bound: BoundPlace[]) => void;

/** Passed where a call has no `out` argument and so collects no place. */
const NO_BOUND_PLACES: BoundPlace[] = [];

/** The slots a function's locals take, and the lanes they hold against its budget. */
export interface FunctionSlots {
  count: number;
  readonly budget: LaneBudget;
}

/** Compiles the expressions of one function body against its scope and its local slots. */
export class ExpressionCompiler implements PlaceContext {
  constructor(
    readonly program: ProgramContext,
    public scope: Scope,
    /** The slots the function's locals take so far; each declaration takes a new one. */
    readonly slots: FunctionSlots
  ) {}

  get structOf() {
    return this.program.structOf;
  }

  binding(name: string, position: SourcePosition): Binding {
    const binding = this.scope.find(name);
    if (!binding) return unsupported(`expected a declaration of ${name}`, position);
    return binding;
  }

  place(node: Expression): Place {
    const place = placeOf(node, this);
    if (!place) return unsupported(`expected a place to write, found ${node.kind}`, node.position);
    return place;
  }

  /** `expression`, for a result the caller keeps: a copy, unless the value is a fresh temporary. */
  owned(node: Expression): Evaluate {
    const evaluate = this.expression(node);
    if (!needsCopy(node) || this.isFreshTemporary(node)) return evaluate;
    const steps = this.walkStepsOf(node);
    const { position } = node;
    return (frame) => copied(frame.run, evaluate(frame), steps, position);
  }

  mayWrite(node: Expression): boolean {
    return this.program.writes.mayWrite(node);
  }

  /** Each operand in order: one a later operand may write is copied as it runs, so it keeps its value. */
  operands(nodes: readonly Expression[]): Evaluate[] {
    const isWrittenLater: boolean[] = [];
    let mayWriteAfter = false;
    for (let index = nodes.length - 1; index >= 0; index--) {
      isWrittenLater[index] = mayWriteAfter;
      if (index > 0) mayWriteAfter ||= this.mayWrite(nodes[index]!);
    }
    return nodes.map((node, index) => (isWrittenLater[index] ? this.owned(node) : this.expression(node)));
  }

  /** `evaluate`, which walks every lane of `node`'s value, with those lanes counted as steps. */
  private walked(node: Expression, evaluate: Evaluate): Evaluate {
    const steps = this.walkStepsOf(node);
    if (steps === 0) return evaluate;
    const { position } = node;
    return (frame) => {
      spendSteps(frame.run, steps, position);
      return evaluate(frame);
    };
  }

  private walkStepsOf(node: Expression): number {
    return walkStepsOf(node.type, fixedArraySizeOf(node), this.structOf);
  }

  /** Whether the value is built anew on each evaluation, so nothing else holds it. */
  private isFreshTemporary(node: Expression): boolean {
    if (this.foldedLanes(node)) return false;
    if (node.kind === 'array construct') return true;
    return node.kind === 'operator' && producesFreshValue(node.op);
  }

  private foldedLanes(node: Expression) {
    return isFoldable(node) ? this.program.folding.lanesOf(node) : undefined;
  }

  expression(node: Expression): Evaluate {
    spendCompileWork(1, node.position);
    const folded = this.foldedLanes(node);
    if (folded) {
      const value = foldedValue(node.type, folded);
      return () => value;
    }
    switch (node.kind) {
      case 'constant': {
        const value = constantValue(node.type, node.values);
        return () => value;
      }
      case 'variable':
        return this.variable(node);
      case 'array construct': {
        const elements = node.elements.map((element) => this.owned(element));
        return this.walked(node, (frame) => elements.map((element) => element(frame)));
      }
      case 'array length':
        return this.arrayLength(node.array);
      case 'whole assign':
        return this.assign(node.target, node.value);
      case 'operator':
        return this.operator(node);
      default:
        return this.placeRead(node);
    }
  }

  private variable(node: Expression & { kind: 'variable' }): Evaluate {
    const { name, position } = node;
    const binding = this.binding(name, position);
    switch (binding.kind) {
      case 'local': {
        const { slot } = binding;
        return (frame) => frame.locals[slot]!;
      }
      case 'global': {
        const { slot } = binding;
        return (frame) => frame.invocation.globals[slot]!;
      }
      case 'shared': {
        const { slot } = binding;
        return (frame) => frame.shared[slot]!;
      }
      case 'constant': {
        const { value } = binding;
        return () => value;
      }
      case 'built-in':
        return builtInVariable(binding.name, position);
      case 'image':
        return unsupported(`expected ${name} only as the first argument of an image function`, position);
      default:
        return this.placeRead(node);
    }
  }

  private placeRead(node: Expression): Evaluate {
    const place = placeOf(node, this);
    return place ? place.read : temporaryRead(node, this);
  }

  /** A fixed length is a constant that evaluates no index of its owner, as glslang folds it. */
  private arrayLength(array: Expression): Evaluate {
    const length = fixedArraySizeOf(array);
    if (length !== undefined) return () => length;
    const inBuffer = runtimeArrayLength(array, this);
    if (inBuffer) return inBuffer;
    const owner = this.expression(array);
    return (frame) => (owner(frame) as Value[]).length;
  }

  private operator(node: OperatorNode): Evaluate {
    const { op, operands, position } = node;
    if (op === 'OP_CALL') return this.call(node as CallNode);
    if (op === 'OP_EMPTY') return () => 0;
    if (op === 'OP_CONSTRUCT') {
      return construction(
        node.type,
        operands.map((operand) => operand.type),
        this.operands(operands)
      );
    }
    if (op === 'OP_STRUCT') {
      const parts = operands.map((operand) => this.owned(operand));
      return this.walked(node, (frame) => parts.map((part) => part(frame)));
    }
    if (op === 'OP_INDEX') return this.placeRead(node);
    if (op === 'OP_SELECT_IF') {
      const [condition, whenTrue, whenFalse] = this.operands(operands);
      return (frame) => (condition!(frame) ? whenTrue!(frame) : whenFalse!(frame));
    }
    if (op === 'OP_AND' || op === 'OP_OR') return this.logical(op, operands);
    if (op === 'OP_ASSIGN') return this.assign(operands[0]!, operands[1]!);
    if (op.startsWith('OP_ASSIGN_')) return this.compoundAssign(node);
    if (/^OP_(POST_)?(IN|DE)CREMENT$/.test(op)) return this.increment(node);
    if (operands.length === 1) {
      const unary = unaryOperation(op, operands[0]!.type);
      if (!unary) return unsupported(`expected an operator this port runs, found ${op}`, position);
      const operand = this.expression(operands[0]!);
      return (frame) => unary(operand(frame));
    }
    const binary = binaryOperation(op, operands[0]!.type, operands[1]!.type);
    if (!binary)
      return unsupported(
        `expected an operator this port runs, found ${op} on ${operands[0]!.type}`,
        position
      );
    const [left, right] = this.operands(operands);
    const evaluate: Evaluate = (frame) => binary(left!(frame), right!(frame));
    return op === 'OP_EQUAL' || op === 'OP_NOT_EQUAL' ? this.walked(operands[0]!, evaluate) : evaluate;
  }

  private logical(op: string, operands: readonly Expression[]): Evaluate {
    const [left, right] = this.operands(operands);
    if (op === 'OP_AND') return (frame) => (left!(frame) as boolean) && (right!(frame) as boolean);
    return (frame) => (left!(frame) as boolean) || (right!(frame) as boolean);
  }

  /** The target's indices run before the value, and its container is found after, as on Godot's GPU. */
  private assign(targetNode: Expression, valueNode: Expression): Evaluate {
    const target = this.place(targetNode);
    const value = this.owned(valueNode);
    if (!hasDynamicIndex(targetNode))
      return (frame) => {
        const result = value(frame);
        target.write(frame, result);
        return result;
      };
    return (frame) => {
      const bound = target.bind(frame);
      const result = value(frame);
      bound.write(result);
      return result;
    };
  }

  private compoundAssign(node: OperatorNode): Evaluate {
    const [targetNode, valueNode] = node.operands;
    const binary = binaryOperation(node.op.replace('OP_ASSIGN_', 'OP_'), targetNode!.type, valueNode!.type);
    if (!binary) return unsupported(`expected an operator this port runs, found ${node.op}`, node.position);
    const target = this.place(targetNode!);
    const value = this.expression(valueNode!);
    // The target is read after the value runs, as Godot's GPU loads it after the right side.
    if (!hasDynamicIndex(targetNode!))
      return (frame) => {
        const right = value(frame);
        const result = binary(target.read(frame), right);
        target.write(frame, result);
        return result;
      };
    return (frame) => {
      const bound = target.bind(frame);
      const right = value(frame);
      const result = binary(bound.read(), right);
      bound.write(result);
      return result;
    };
  }

  private increment(node: OperatorNode): Evaluate {
    const next = stepped(node.type, node.op.endsWith('INCREMENT') ? 1 : -1);
    const target = this.place(node.operands[0]!);
    const givesOld = node.op.startsWith('OP_POST_');
    if (!hasDynamicIndex(node.operands[0]!))
      return (frame) => {
        const old = target.read(frame);
        const result = next(old);
        target.write(frame, result);
        return givesOld ? old : result;
      };
    return (frame) => {
      const bound = target.bind(frame);
      const old = bound.read();
      const result = next(old);
      bound.write(result);
      return givesOld ? old : result;
    };
  }

  private call(node: CallNode): Evaluate {
    if (isBarrier(node.function))
      return unsupported(
        `expected ${node.function}() as a statement in the shader's control flow`,
        node.position
      );
    const user = this.calleeOf(node);
    if (user) {
      if (this.program.hasBarrier(node.function))
        return unsupported(
          `expected a call of ${node.rname}, which waits at a barrier, as a statement`,
          node.position
        );
      return this.userCall(node);
    }
    return compileBuiltInCall(node, this);
  }

  /** `in` arguments copy in, `out` and `inout` copy back once the call returns (GLSL 4.60, 6.1.1). */
  userCall(node: CallNode): Evaluate {
    const target = this.calleeOf(node)!;
    const args = this.callArguments(node);
    if (!args.hasOutputs)
      return (frame) => {
        const callee = target.enter(frame, args.locals(frame, NO_BOUND_PLACES));
        target.run(callee);
        return callee.returned ?? 0;
      };
    return (frame) => {
      const bound: BoundPlace[] = [];
      const callee = target.enter(frame, args.locals(frame, bound));
      target.run(callee);
      args.writeBack(callee, bound);
      return callee.returned ?? 0;
    };
  }

  /** The user function `node` calls, compiled for its opaque arguments, or nothing for a built-in. */
  calleeOf(node: CallNode): CompiledFunction | undefined {
    return this.program.functionNamed(node.function, this.opaqueArguments(node));
  }

  private opaqueArguments(node: CallNode): OpaqueArguments {
    return node.operands.map((operand) => this.opaqueArgument(operand));
  }

  /** The resource `operand` names, and the element it selects of an image array, or nothing for a value. */
  private opaqueArgument(operand: Expression): OpaqueArgument | undefined {
    if (operand.kind === 'array element') {
      const binding = operand.array.kind === 'variable' ? this.scope.find(operand.array.name) : undefined;
      return binding?.kind === 'image' ? { binding, element: this.expression(operand.index) } : undefined;
    }
    const binding = operand.kind === 'variable' ? this.scope.find(operand.name) : undefined;
    if (binding?.kind === 'sampler') return { binding };
    if (binding?.kind !== 'image') return undefined;
    const { elementSlot } = binding;
    return elementSlot === undefined
      ? { binding }
      : { binding, element: (frame) => frame.locals[elementSlot]! };
  }

  /** The values a call passes, and how it writes `out` parameters back to the caller's places. */
  callArguments(node: CallNode): CallArguments {
    const target = this.calleeOf(node)!;
    const opaque = this.opaqueArguments(node);
    const fills: ArgumentFill[] = [];
    const outputs: { slot: number; steps: number; position: SourcePosition }[] = [];
    node.operands.forEach((operand, index) => {
      const slot = target.parameterSlots[index]!;
      const passed = opaque[index];
      if (passed) {
        const { element } = passed;
        if (element) fills.push((frame, locals) => void (locals[slot] = element(frame)));
        return;
      }
      const qualifier = node.qualifiers[index];
      if (qualifier === 'in') {
        const value = this.owned(operand);
        fills.push((frame, locals) => void (locals[slot] = value(frame)));
        return;
      }
      const place = this.place(operand);
      const initial = qualifier === 'out' ? target.parameterZeros[index]! : undefined;
      const steps = this.walkStepsOf(operand);
      const { position } = operand;
      outputs.push({ slot, steps, position });
      fills.push((frame, locals, bound) => {
        const found = place.bind(frame);
        bound.push(found);
        locals[slot] = initial ? initial(frame.run) : copied(frame.run, found.read(), steps, position);
      });
    });
    return {
      hasOutputs: outputs.length > 0,
      locals(frame, bound) {
        const locals = target.newLocals();
        for (const fill of fills) fill(frame, locals, bound);
        return locals;
      },
      writeBack(callee, bound) {
        for (let index = 0; index < outputs.length; index++) {
          const { slot, steps, position } = outputs[index]!;
          if (steps !== 0) spendSteps(callee.run, steps, position);
          bound[index]!.write(callee.locals[slot]!);
        }
      },
    };
  }

  /** This compiler for code that reads names in `scope`. */
  inScope(scope: Scope): ExpressionCompiler {
    return new ExpressionCompiler(this.program, scope, this.slots);
  }
}

/** A constant's lanes, a float as the 32-bit float it is at run time: the parser holds doubles. */
function constantValue(type: string, values: readonly (number | boolean)[]): Value {
  const shape = glslShapeOf(type);
  const lanes = values.map((value) => (shape ? convertedLane(shape.scalar, shape.scalar, value) : value));
  return lanes.length === 1 ? lanes[0]! : lanes;
}

/** Whether a value of the node's type is an array of lanes, members or elements, not one lane. */
function needsCopy(node: Expression): boolean {
  if (hasArraySize(node)) return true;
  const shape = glslShapeOf(node.type);
  return !shape || laneCountOf(shape) > 1;
}

const isFoldable = (node: Expression) => node.kind === 'operator' || node.kind === 'member';

/** glslang sizes a folded `==` as its operands, so the lanes past the result's own are dropped. */
function foldedValue(type: string, lanes: readonly (number | boolean)[]): Value {
  const shape = glslShapeOf(type);
  return constantValue(type, shape ? lanes.slice(0, laneCountOf(shape)) : lanes);
}

function builtInVariable(name: string, position: SourcePosition): Evaluate {
  switch (name) {
    case 'gl_GlobalInvocationID':
      return (frame) => frame.invocation.globalId as Value[];
    case 'gl_LocalInvocationID':
      return (frame) => frame.invocation.localId as Value[];
    case 'gl_WorkGroupID':
      return (frame) => frame.invocation.groupId as Value[];
    case 'gl_LocalInvocationIndex':
      return (frame) => frame.invocation.localIndex;
    case 'gl_NumWorkGroups':
      return (frame) => frame.run.groupCount as Value[];
    case 'gl_WorkGroupSize':
      return (frame) => frame.run.workgroupSize as Value[];
    default:
      return unsupported(`expected a compute built-in this port runs, found ${name}`, position);
  }
}

/** Whether a place names an element by an index that is not a constant. */
const hasDynamicIndex = (target: Expression) =>
  someIn(
    everyExpression(target),
    (part) =>
      (part.kind === 'array element' && part.index.kind !== 'constant') ||
      (part.kind === 'operator' && part.op === 'OP_INDEX' && part.operands[1]?.kind !== 'constant')
  );
