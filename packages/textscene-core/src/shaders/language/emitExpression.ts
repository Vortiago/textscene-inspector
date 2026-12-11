import { property, select } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { builtInCall } from './emitBuiltIn.js';
import { constantNode } from './emitConstant.js';
import { assignedOperator, constructed, element, OPERATIONS } from './emitOperation.js';
import type { EmitScope } from './emitScope.js';
import {
  copyInto,
  declareVariables,
  isArrayValue,
  isStructValue,
  inVar,
  type StructOf,
  type Value,
  variablesOf,
} from './emitValue.js';
import type { CalledFunctions, CallResult } from './emitCall.js';
import type { Lanes } from './glslangCalls.js';
import type { GlslangFolding } from './glslangFolding.js';
import { GuardFolding } from './guardFolding.js';
import { isAssignOperator } from './operators.js';
import { STEPS, writtenTargets } from './assignment.js';
import { arraySizeOf, isCall } from './treeWalk.js';
import type { CallNode, Expression, OperatorNode } from './shaderTree.js';
import { swizzleLanes } from './swizzle.js';
import { shapeOf } from './types.js';

const LANE_LETTERS = 'xyzw';

/** What every function of a shader emits with: its structs and the functions it calls. */
export interface EmitContext {
  readonly structOf: StructOf;
  readonly functions: CalledFunctions;
}

export class ExpressionEmitter {
  constructor(
    private readonly scope: EmitScope,
    private readonly folding: GlslangFolding,
    private readonly context: EmitContext
  ) {}

  private get structOf(): StructOf {
    return this.context.structOf;
  }

  /** The node of an expression of a value type. */
  node(expression: Expression): Node {
    return this.value(expression) as Node;
  }

  value(expression: Expression): Value {
    // Only a guard's shape is folded here, so a plain operator costs no second walk of its operands.
    const folded =
      this.folding.lanesOf(expression) ??
      (isGuardShape(expression) ? this.guardLanes(expression) : undefined);
    if (folded) return constantNode(expression.type, folded);
    switch (expression.kind) {
      case 'constant':
        return constantNode(expression.type, expression.values);
      case 'variable':
        return this.scope.find(expression.name);
      case 'member':
        return swizzle(this.node(expression.owner), swizzleLanes(expression));
      case 'field': {
        const owner = this.value(expression.owner);
        if (!isStructValue(owner)) throw new Error(`expected a struct to read .${expression.name} of`);
        return owner.members.get(expression.name)!;
      }
      case 'array element':
        return this.arrayElement(expression.array, expression.index);
      case 'array construct':
        // Kept in new variables, so no later write changes an element read here.
        return variablesOf(
          {
            kind: 'array',
            count: expression.arraySize,
            element: (index) => this.value(expression.elements[index as number]!),
          },
          expression.type,
          expression.arraySize,
          this.structOf
        );
      case 'array length':
        return constantNode('int', [arraySizeOf(expression.array)]);
      case 'whole assign': {
        const target = this.value(expression.target);
        copyInto(target, this.value(expression.value));
        return target;
      }
      case 'operator':
        return this.operator(expression);
    }
  }

  /** A guard's value where it rests on literals, as `bool(implementation_data.flags & 1u)`, or nothing. */
  guardLanes(expression: Expression): Lanes | undefined {
    const guards = new GuardFolding(
      this.folding,
      (name) => this.scope.lookup(name),
      (name) => this.context.functions.constantResult(name)
    );
    return guards.lanesOf(expression);
  }

  private arrayElement(arrayExpression: Expression, index: Expression): Value {
    const owner = this.indexedArray(arrayExpression);
    if (!isArrayValue(owner)) throw new Error('expected an array to index');
    const lane = this.folding.lanesOf(index)?.[0];
    return owner.element(lane === undefined ? this.node(index) : (lane as number) | 0);
  }

  /** A called array is copied out first: three types no member of a results struct it has not built. */
  private indexedArray(arrayExpression: Expression): Value {
    const owner = this.value(arrayExpression);
    if (!isCall(arrayExpression)) return owner;
    return variablesOf(owner, arrayExpression.type, arraySizeOf(arrayExpression), this.structOf);
  }

  private operator(expression: OperatorNode): Value {
    const { op, operands } = expression;
    if (isCall(expression)) return this.called(expression);
    if (op === 'OP_STRUCT') return this.structConstruct(expression);
    if (op === 'OP_SELECT_IF') return this.selected(expression);
    if (op === 'OP_AND' || op === 'OP_OR') return this.shortCircuit(expression);
    if (isAssignOperator(op)) return this.assigned(expression);
    if (Object.hasOwn(STEPS, op)) return this.stepped(expression);
    const nodes = operands.map((operand) => this.node(operand));
    const types = operands.map((operand) => operand.type);
    if (op === 'OP_CONSTRUCT') return constructed(expression.type, nodes, types);
    if (op === 'OP_INDEX') return element(nodes[0]!, nodes[1]!);
    return OPERATIONS[op]!(nodes, types);
  }

  /** A call that stands as a statement: a built-in's value is dropped, its out writes kept. */
  callStatement(call: CallNode): void {
    if (call.row.id !== 'OP_CALL') {
      this.called(call);
      return;
    }
    this.writeBack(call, this.context.functions.callAsStatement(call.function, this.passed(call)));
  }

  /** A call in an expression, and its result. */
  private called(call: CallNode): Value {
    if (call.row.id !== 'OP_CALL') return this.builtInCalled(call);
    const called = this.context.functions.call(call.function, this.passed(call));
    this.writeBack(call, called);
    return called.result;
  }

  /** A built-in that writes an argument stores a non-void value in a variable, so its writes stay. */
  private builtInCalled(call: CallNode): Value {
    const outs = call.operands.map((operand, index) =>
      call.qualifiers[index] === 'out' ? (property(operand.type) as unknown as Node) : undefined
    );
    const nodes = call.operands.map((operand, index) => outs[index] ?? this.node(operand));
    const node = builtInCall(call.function, call.row, nodes);
    if (outs.every((out) => out === undefined)) return node;
    let result = node;
    if (call.type !== 'void') {
      result = property(call.type) as unknown as Node;
      result.assign(node);
    }
    this.writeBack(call, { result, written: outs.filter((out) => out !== undefined) });
    return result;
  }

  /** The value of each argument of a call but an `out` one. */
  private passed(call: CallNode): (Value | undefined)[] {
    return call.operands.map((operand, index) =>
      call.qualifiers[index] === 'out' ? undefined : this.value(operand)
    );
  }

  /** Each `out` and `inout` place of a call written from what the call gives back, in order. */
  private writeBack(call: CallNode, { written }: CallResult): void {
    writtenTargets(call).forEach((place, index) => copyInto(this.value(place), written[index]!));
  }

  /** `Pair(a, b)`: each member's value, kept in the struct's own variables. */
  private structConstruct(expression: OperatorNode): Value {
    const struct = this.structOf(expression.type)!;
    const variables = declareVariables(expression.type, 0, this.structOf);
    if (!isStructValue(variables)) throw new Error(`expected the struct ${struct.name}`);
    struct.members.forEach((member, index) =>
      copyInto(variables.members.get(member.name)!, this.value(expression.operands[index]!))
    );
    return variables;
  }

  /** `c ? a : b`: neither side writes, so both run and `select` picks one. */
  /** `a ? b : c`. A condition that folds emits only the operand it takes, so WebGL counts no other. */
  private selected({ operands }: OperatorNode): Node {
    const guard = this.guardLanes(operands[0]!);
    if (guard !== undefined) return this.node(operands[guard[0] ? 1 : 2]!);
    const [condition, then, otherwise] = operands.map((operand) => this.node(operand)) as [Node, Node, Node];
    return choose(condition, then, otherwise);
  }

  /** `a && b` and `a || b`: `b` writes nothing, so it runs whatever `a` decides. */
  private shortCircuit({ op, operands }: OperatorNode): Node {
    const [test, second] = operands.map((operand) => this.node(operand)) as [Node, Node];
    const decided = constantNode('bool', [op === 'OP_OR']);
    return op === 'OP_AND' ? choose(test, second, decided) : choose(test, decided, second);
  }

  /** `a = b` or `a op= b`. The target is a fresh node at each read, so no node is read twice. */
  private assigned(expression: OperatorNode): Node {
    const [target, source] = expression.operands as [Expression, Expression];
    const value = this.node(source);
    const operator = assignedOperator(expression.op);
    const result =
      operator === undefined
        ? value
        : OPERATIONS[operator]!([this.node(target), value], [target.type, source.type]);
    this.node(target).assign(result);
    return this.node(target);
  }

  /** `++a`, `--a`, `a++` and `a--`: one of the target's type added or taken. */
  private stepped(expression: OperatorNode): Node {
    const target = expression.operands[0]!;
    const step = STEPS[expression.op]!;
    const old = inVar(this.node(target));
    const scalar = shapeOf(target.type)!.scalar;
    this.node(target).assign(
      OPERATIONS[step.operator]!([old, constantNode(scalar, [1])], [target.type, scalar])
    );
    return step.givesNew ? this.node(target) : old;
  }
}

const choose = (test: Node, onTrue: Node, onFalse: Node) =>
  (select as unknown as (...operands: Node[]) => Node)(test, onTrue, onFalse);

const swizzle = (owner: Node, lanes: readonly number[]) =>
  (owner as unknown as Record<string, Node>)[lanes.map((lane) => LANE_LETTERS[lane]).join('')]!;

/** An `&&`, an `||` or a call of no arguments: the shapes of Godot's guards on specialisation constants. */
function isGuardShape(expression: Expression): boolean {
  if (expression.kind !== 'operator') return false;
  if (expression.op === 'OP_AND' || expression.op === 'OP_OR') return true;
  return isCall(expression) && expression.row.id === 'OP_CALL' && expression.operands.length === 0;
}
