import { perObject } from '@textscene/utils/perObject';
import { isWriteOperator, writtenTargets } from '../assignment.js';
import type {
  CallNode,
  DeclarationNode,
  Expression,
  FunctionNode,
  OperatorNode,
  Statement,
  StructOf,
  VariableNode,
} from '../shaderTree.js';
import { arraySizeOf, isCall, subExpressions, withSubExpressions } from '../treeWalk.js';
import { isOpaqueType } from '../types.js';
import type { FreshNames } from './freshNames.js';
import { assign, declaration, flow, flowBody, ifStatement, not, variable } from './nodes.js';
import { rewriteFunction } from './rewrite.js';

export function lowerSideEffects(
  definition: FunctionNode,
  names: FreshNames,
  structOf?: StructOf
): FunctionNode {
  // A module-wide cache makes GC process every expression across many shader edits at once.
  const isHoisted = perObject(
    (part: Expression): boolean =>
      writtenTargets(part).length > 0 || isArraySelect(part) || subExpressions(part).some(isHoisted)
  );
  return rewriteFunction(definition, (statement) =>
    new Hoist(names, isHoisted, structOf).statement(statement)
  );
}

/** The statements one statement's writes become, gathered in GLSL's order of evaluation. */
class Hoist {
  private readonly statements: Statement[] = [];

  constructor(
    private readonly names: FreshNames,
    private readonly isHoisted: (part: Expression) => boolean,
    private readonly structOf?: StructOf
  ) {}

  /** `statement` after the statements its writes need, or `statement` alone when nothing moves. */
  statement(statement: Statement): Statement | readonly Statement[] {
    switch (statement.kind) {
      case 'block':
      case 'slot':
        return statement;
      case 'declaration':
        return this.declaration(statement);
      case 'control flow':
        return this.done({
          ...statement,
          expressions: statement.expressions.map((part) => this.expression(part)),
        });
      default:
        return this.done(this.expression(statement));
    }
  }

  private done(statement: Statement): Statement | readonly Statement[] {
    return this.statements.length === 0 ? statement : [...this.statements, statement];
  }

  /** One declaration for each name, so a value that writes runs after the names before it. */
  private declaration(declaration: DeclarationNode): Statement | readonly Statement[] {
    if (!declaration.declarators.some((declarator) => declarator.value && this.isHoisted(declarator.value)))
      return declaration;
    for (const declarator of declaration.declarators) {
      const value = declarator.value && this.expression(declarator.value);
      this.statements.push({ ...declaration, declarators: [{ ...declarator, ...(value ? { value } : {}) }] });
    }
    return this.statements;
  }

  /** `expression` with each write it holds ordered by the statements gathered before it. */
  private expression(expression: Expression): Expression {
    if (!this.isHoisted(expression)) return expression;
    if (expression.kind === 'whole assign')
      return {
        ...expression,
        target: this.place(expression.target, this.isHoisted(expression.value)),
        value: this.expression(expression.value),
      };
    if (expression.kind !== 'operator') return this.inOrder(expression);
    const { op } = expression;
    if (op === 'OP_SELECT_IF') return this.selected(expression);
    if (op === 'OP_AND' || op === 'OP_OR') return this.shortCircuit(expression);
    if (isWriteOperator(op)) return this.assigned(expression);
    if (isCall(expression)) return this.called(expression);
    return this.inOrder(expression);
  }

  /** glslang copies non-const inputs after evaluating all arguments (GlslangToSpv.cpp:6424). */
  private called(call: CallNode): Expression {
    const isWritingPlaces = call.qualifiers.filter((qualifier) => qualifier !== 'in').length > 1;
    let lastWrite = call.operands.length - 1;
    while (lastWrite >= 0 && !this.isHoisted(call.operands[lastWrite]!)) lastWrite--;
    const operands = call.operands.map((operand, index) => {
      const beforeWrite = index < lastWrite;
      if (call.qualifiers[index] !== 'in') return this.place(operand, beforeWrite || isWritingPlaces);
      if (call.row.id === 'OP_CALL' && !call.constInputs?.[index] && beforeWrite)
        return this.place(operand, true);
      const value = this.expression(operand);
      return beforeWrite ? this.kept(value) : value;
    });
    return { ...call, operands };
  }

  /** Each part in order. Before a part that moves statements out, the values read so far are kept. */
  private inOrder(expression: Expression): Expression {
    const parts: Expression[] = [];
    let keptBefore = 0;
    for (const part of subExpressions(expression)) {
      if (this.isHoisted(part)) {
        // eslint-disable-next-line work/nested-loop-spends-work -- `keptBefore` moves past each part, so each is kept once.
        for (let index = keptBefore; index < parts.length; index++) parts[index] = this.kept(parts[index]!);
        keptBefore = parts.length;
      }
      parts.push(this.expression(part));
    }
    return rebuilt(expression, parts);
  }

  /** `a = b`, `a op= b` and the steps: the place's indices first, then `b`. */
  private assigned(expression: OperatorNode): Expression {
    const [target, ...rest] = expression.operands as [Expression, ...Expression[]];
    const place = this.place(target, rest.some(this.isHoisted));
    return { ...expression, operands: [place, ...rest.map((part) => this.expression(part))] };
  }

  /** Outermost first. Every index when `isValueWriting`, since GLSL reads the place before the value. */
  private place(target: Expression, isValueWriting: boolean): Expression {
    const index = (part: Expression) =>
      isValueWriting || this.isHoisted(part) ? this.kept(this.expression(part)) : part;
    if (target.kind === 'array element')
      return { ...target, array: this.place(target.array, isValueWriting), index: index(target.index) };
    if (target.kind === 'operator' && target.op === 'OP_INDEX') {
      const [owner, at] = target.operands as [Expression, Expression];
      return { ...target, operands: [this.place(owner, isValueWriting), index(at)] };
    }
    if (target.kind === 'member' || target.kind === 'field')
      return { ...target, owner: this.place(target.owner, isValueWriting) };
    // A computed argument already has a value when glslang saves its access chain.
    if (target.kind === 'variable' || target.kind === 'constant') return target;
    return this.declared(target, this.expression(target));
  }

  /** `c ? a : b` with a side that writes, or over arrays: `T t; if (c) t = a; else t = b;`. */
  private selected(expression: OperatorNode): Expression {
    const [condition, then, otherwise] = expression.operands as [Expression, Expression, Expression];
    const test = this.expression(condition);
    const isValueSelect =
      !this.isHoisted(then) && !this.isHoisted(otherwise) && arraySizeOf(expression) === 0;
    if (isValueSelect)
      return { ...expression, operands: [test, this.expression(then), this.expression(otherwise)] };
    const result = this.declared(expression, undefined);
    const branch = (part: Expression) => flowBody(this.assignedIn(result, part), part.position);
    this.statements.push(flow('FLOW_OP_IF', [test], [branch(then), branch(otherwise)], expression.position));
    return result;
  }

  /** `a && b` or `a || b` with `b` hoisted: `bool t = a; if (t) t = b;`, or `if (!t)` for `||`. */
  private shortCircuit(expression: OperatorNode): Expression {
    const [first, second] = expression.operands as [Expression, Expression];
    const test = this.expression(first);
    if (!this.isHoisted(second)) return { ...expression, operands: [test, second] };
    const result = this.declared(expression, test);
    const runsSecond = expression.op === 'OP_AND' ? result : not(result);
    this.statements.push(ifStatement(runsSecond, this.assignedIn(result, second), expression.position));
    return result;
  }

  /** The statements that write `part` into `result`, its own writes ordered first. */
  private assignedIn(result: VariableNode, part: Expression): Statement[] {
    const inner = new Hoist(this.names, this.isHoisted, this.structOf);
    const value = inner.expression(part);
    return [...inner.statements, assign(result, value)];
  }

  /** `value` kept in a variable declared now, or `value` itself when no write can change it. */
  private kept(value: Expression): Expression {
    if (value.kind === 'constant') return value;
    // A sampler stays bound at the read. Only the indices selecting its texture can change.
    if ((isOpaqueType(value.type) || value.type === 'samplerExternalOES') && !this.structOf?.(value.type)) {
      if (value.kind === 'operator' && value.op === 'OP_CONSTRUCT')
        return withSubExpressions(value, (operand) => this.kept(operand));
      return this.place(value, true);
    }
    return this.declared(value, value);
  }

  /** A fresh variable of `expression`'s type, declared now with `value`, or with none. */
  private declared(expression: Expression, value: Expression | undefined): VariableNode {
    const arraySize = arraySizeOf(expression);
    const name = this.names.next('value');
    const { type, position } = expression;
    this.statements.push(declaration(name, type, value, position, arraySize));
    return variable(name, type, position, arraySize);
  }
}

const isArraySelect = (expression: Expression) =>
  expression.kind === 'operator' && expression.op === 'OP_SELECT_IF' && arraySizeOf(expression) > 0;

/** `expression` with its parts replaced by `parts`, in the order `withSubExpressions` gives them. */
function rebuilt(expression: Expression, parts: readonly Expression[]): Expression {
  let next = 0;
  return withSubExpressions(expression, () => parts[next++]!);
}
