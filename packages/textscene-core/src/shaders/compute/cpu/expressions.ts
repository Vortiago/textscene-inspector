import type { CallNode, Expression, OperatorNode } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { swizzleLanes } from '../../language/swizzle.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { compileBuiltInCall, isBarrier } from './calls.js';
import { construction } from './constructors.js';
import type { Frame } from './frame.js';
import { convertedLane, type Value } from './lanes.js';
import { binaryOperation, stepped, unaryOperation } from './operators.js';
import {
  placeOf,
  runtimeArrayLength,
  type BoundPlace,
  type Evaluate,
  type Place,
  type PlaceContext,
} from './places.js';
import type { CompiledFunction, OpaqueArguments, ProgramContext } from './compiledProgram.js';
import { Scope, type Binding } from './scope.js';
import { cloned } from './values.js';

const unsupported = (reason: string, position: SourcePosition): never => {
  throw new ComputeRefusal('unsupported', reason, position);
};

/** The values one call passes, and the write of its `out` and `inout` parameters back once it returns. */
export interface BoundCall {
  readonly args: Value[];
  writeBack(callee: Frame): void;
}

type ArgumentSource =
  | { kind: 'opaque' }
  | { kind: 'in'; value: Evaluate }
  | { kind: 'out' | 'inout'; place: Place; slot: number };

/** Compiles the expressions of one function body against its scope and its local slots. */
export class ExpressionCompiler implements PlaceContext {
  constructor(
    readonly program: ProgramContext,
    public scope: Scope,
    /** The slots the function's locals take so far; each declaration takes a new one. */
    readonly slots: { count: number }
  ) {}

  get structOf() {
    return this.program.structOf;
  }

  binding(name: string, position: SourcePosition): Binding {
    const binding = this.scope.lookup(name);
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
    return (frame) => cloned(evaluate(frame));
  }

  /** Whether the value is built anew on each evaluation, so nothing else holds it. */
  private isFreshTemporary(node: Expression): boolean {
    if (this.foldedLanes(node)) return false;
    if (node.kind === 'array construct') return true;
    if (node.kind !== 'operator') return false;
    return !SHARING_OPERATORS.test(node.op);
  }

  private foldedLanes(node: Expression) {
    return isFoldable(node) ? this.program.folding.lanesOf(node) : undefined;
  }

  expression(node: Expression): Evaluate {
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
        return (frame) => elements.map((element) => element(frame));
      }
      case 'array length':
        return this.arrayLength(node.array);
      case 'whole assign': {
        const target = this.place(node.target);
        const value = this.expression(node.value);
        return (frame) => {
          const result = value(frame);
          target.write(frame, result);
          return result;
        };
      }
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
        const { index } = binding;
        return (frame) => frame.invocation.globals[index]!;
      }
      case 'shared': {
        const { index } = binding;
        return (frame) => frame.shared[index]!;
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
    if (place) return place.read;
    return this.temporaryRead(node);
  }

  /** A part of a value no place holds, as `f()[1]` or `(a + b).x`: the whole value, then the part. */
  private temporaryRead(node: Expression): Evaluate {
    if (node.kind === 'member') {
      const owner = this.expression(node.owner);
      const lanes = swizzleLanes(node);
      if (lanes.length === 1) return (frame) => (owner(frame) as Value[])[lanes[0]!]!;
      return (frame) => {
        const value = owner(frame) as Value[];
        return lanes.map((lane) => value[lane]!);
      };
    }
    if (node.kind === 'field') {
      const owner = this.expression(node.owner);
      const { name } = node;
      const index = this.structOf(node.owner.type)!.members.findIndex((member) => member.name === name);
      return (frame) => (owner(frame) as Value[])[index]!;
    }
    if (node.kind === 'array element' || (node.kind === 'operator' && node.op === 'OP_INDEX')) {
      const [ownerNode, indexNode] =
        node.kind === 'array element' ? [node.array, node.index] : [node.operands[0]!, node.operands[1]!];
      const owner = this.expression(ownerNode);
      const index = this.expression(indexNode);
      const shape = glslShapeOf(ownerNode.type);
      const rows =
        shape && shape.columns > 1 && !('arraySize' in ownerNode && ownerNode.arraySize !== undefined)
          ? shape.rows
          : 0;
      return (frame) => {
        const value = owner(frame) as Value[];
        const at = index(frame) as number;
        if (rows > 0) return value.slice(at * rows, at * rows + rows);
        return value[at] ?? 0;
      };
    }
    return unsupported(`expected a readable expression, found ${node.kind}`, node.position);
  }

  private arrayLength(array: Expression): Evaluate {
    const inBuffer = runtimeArrayLength(array, this);
    if (inBuffer) return inBuffer;
    if ('arraySize' in array && typeof array.arraySize === 'number') {
      const length = array.arraySize;
      return () => length;
    }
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
        operands.map((operand) => this.expression(operand))
      );
    }
    if (op === 'OP_STRUCT') {
      const parts = operands.map((operand) => this.owned(operand));
      return (frame) => parts.map((part) => part(frame));
    }
    if (op === 'OP_INDEX') return this.placeRead(node);
    if (op === 'OP_SELECT_IF') {
      const [condition, whenTrue, whenFalse] = operands.map((operand) => this.expression(operand));
      return (frame) => (condition!(frame) ? whenTrue!(frame) : whenFalse!(frame));
    }
    if (op === 'OP_AND' || op === 'OP_OR') return this.logical(op, operands);
    if (op === 'OP_ASSIGN') {
      const target = this.place(operands[0]!);
      const value = this.expression(operands[1]!);
      return (frame) => {
        const result = value(frame);
        target.write(frame, result);
        return result;
      };
    }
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
    const [left, right] = operands.map((operand) => this.expression(operand));
    return (frame) => binary(left!(frame), right!(frame));
  }

  private logical(op: string, operands: readonly Expression[]): Evaluate {
    const [left, right] = operands.map((operand) => this.expression(operand));
    if (op === 'OP_AND') return (frame) => (left!(frame) as boolean) && (right!(frame) as boolean);
    return (frame) => (left!(frame) as boolean) || (right!(frame) as boolean);
  }

  private compoundAssign(node: OperatorNode): Evaluate {
    const [targetNode, valueNode] = node.operands;
    const binary = binaryOperation(node.op.replace('OP_ASSIGN_', 'OP_'), targetNode!.type, valueNode!.type);
    if (!binary) return unsupported(`expected an operator this port runs, found ${node.op}`, node.position);
    const target = this.place(targetNode!);
    const value = this.expression(valueNode!);
    const update = (old: Value, frame: Frame) => binary(old, value(frame));
    return (frame) => target.modify(frame, update);
  }

  private increment(node: OperatorNode): Evaluate {
    const next = stepped(node.type, node.op.endsWith('INCREMENT') ? 1 : -1);
    const target = this.place(node.operands[0]!);
    if (!node.op.startsWith('OP_POST_')) return (frame) => target.modify(frame, next);
    // Written by `update` and read once `modify` returns: `next` runs no user code in between.
    let before: Value = 0;
    const update = (old: Value) => ((before = old), next(old));
    return (frame) => {
      target.modify(frame, update);
      return before;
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
    const bind = this.callArguments(node);
    return (frame) => {
      const { args, writeBack } = bind(frame);
      const callee = target.enter(frame, args);
      target.run(callee);
      writeBack(callee);
      return callee.returned ?? 0;
    };
  }

  /** The user function `node` calls, compiled for its opaque arguments, or nothing for a built-in. */
  calleeOf(node: CallNode): CompiledFunction | undefined {
    return this.program.functionNamed(node.function, this.opaqueArguments(node));
  }

  private opaqueArguments(node: CallNode): OpaqueArguments {
    return node.operands.map((operand) => {
      if (operand.kind !== 'variable') return undefined;
      const binding = this.scope.lookup(operand.name);
      return binding?.kind === 'image' || binding?.kind === 'sampler' ? binding : undefined;
    });
  }

  /** The values a call passes, and how it writes `out` parameters back to the caller's places. */
  callArguments(node: CallNode): (frame: Frame) => BoundCall {
    const target = this.calleeOf(node)!;
    const opaque = this.opaqueArguments(node);
    const zeros = target.parameterZeros;
    const arguments_ = node.operands.map((operand, index): ArgumentSource => {
      if (opaque[index] !== undefined) return { kind: 'opaque' };
      const qualifier = node.qualifiers[index];
      if (qualifier === 'in') return { kind: 'in', value: this.owned(operand) };
      return {
        kind: qualifier === 'out' ? 'out' : 'inout',
        place: this.place(operand),
        slot: target.parameterSlots[index]!,
      };
    });
    return (frame) => {
      const bound: { place: BoundPlace; slot: number }[] = [];
      const args = arguments_.map((argument, index) => {
        if (argument.kind === 'opaque') return 0;
        if (argument.kind === 'in') return argument.value(frame);
        const place = argument.place.bind(frame);
        bound.push({ place, slot: argument.slot });
        return argument.kind === 'out' ? cloned(zeros[index]!) : cloned(place.read());
      });
      return {
        args,
        writeBack(callee) {
          for (const { place, slot } of bound) place.write(callee.locals[slot]!);
        },
      };
    };
  }

  child(): ExpressionCompiler {
    return new ExpressionCompiler(this.program, this.scope.child(), this.slots);
  }
}

/** A constant's lanes, a float as the 32-bit float it is at run time: the parser holds doubles. */
function constantValue(type: string, values: readonly (number | boolean)[]): Value {
  const shape = glslShapeOf(type);
  const lanes = values.map((value) => (shape ? convertedLane(shape.scalar, shape.scalar, value) : value));
  return lanes.length === 1 ? lanes[0]! : lanes;
}

/** The operators whose result is a value a place or an operand holds; every other one builds a new value. */
const SHARING_OPERATORS = /^OP_(INDEX|SELECT_IF|ASSIGN(_\w+)?|(POST_)?(IN|DE)CREMENT)$/;

/** Whether a value of the node's type is an array of lanes, members or elements, not one lane. */
function needsCopy(node: Expression): boolean {
  if ('arraySize' in node && node.arraySize !== undefined) return true;
  const shape = glslShapeOf(node.type);
  return !shape || shape.columns * shape.rows > 1;
}

const isFoldable = (node: Expression) => node.kind === 'operator' || node.kind === 'member';

/** glslang sizes a folded `==` as its operands, so the lanes past the result's own are dropped. */
function foldedValue(type: string, lanes: readonly (number | boolean)[]): Value {
  const shape = glslShapeOf(type);
  return constantValue(type, shape ? lanes.slice(0, shape.columns * shape.rows) : lanes);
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
