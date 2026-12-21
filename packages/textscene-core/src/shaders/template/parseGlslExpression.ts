import { spendCompileWork } from '../language/compileWork.js';
import type { InstructionRow } from '../language/instructionTable.generated.js';
import { ShadingLanguageError, type SourcePosition } from '../language/shadingLanguageError.js';
import type {
  CallNode,
  MemberNode,
  ConstantNode,
  Expression,
  OperatorNode,
  Qualifier,
  Scalar,
  StructMember,
} from '../language/shaderTree.js';
import { writtenArguments } from '../language/outArguments.js';
import { swizzled } from '../language/swizzle.js';
import { arraySizeOf, RUNTIME_SIZED, typeName } from '../language/treeWalk.js';
import { isOpaqueType } from '../language/types.js';
import {
  glslShapeOf,
  isTypeKeyword,
  shapeName,
  commonScalar,
  withScalar,
  canonicalType,
  convertsImplicitly,
  isIntegerScalar,
  isSixteenBit,
  arrayOf,
  elementOf,
  isSameType,
  isMatrixShape,
  isScalarShape,
  laneCountOf,
  lengthOf,
  type GlslShape,
  type SizedType,
} from './glslTypes.js';
import { constantScalar } from './constantValue.js';
import { builtInOverloads, constructorRow, namedRow, operatorRow, resolvedOverload } from './glslRows.js';
import type { PpToken } from './ppScanner.js';
import { unportedRefusal } from './unportedGlsl.js';
import type { TemplateCursor } from './templateCursor.js';
import { memberIndexOf } from '../language/memberIndex.js';
import { expressionDepth, MAX_ARRAY_DIMENSIONS, MAX_EXPRESSION_DEPTH } from '../language/expressionLimits.js';

export { RUNTIME_SIZED };

/** What a name stands for: its type, its array size, and whether a write to it is refused. */
export interface TemplateVariable {
  readonly type: string;
  readonly arraySize?: number;
  readonly isConst?: boolean;
  /** A stage input, a uniform, a `readonly` buffer or a built-in the stage only reads. */
  readonly isReadOnly?: true;
  /** The constant lanes of a `const` with a value. */
  readonly values?: readonly Scalar[];
  /** An array sized by a specialisation constant expression, so no constant index is checked against it. */
  readonly isSpecialisedSize?: true;
  /** A `constant_id` constant, which glslang folds into no front-end constant. */
  readonly isSpecialization?: true;
}

/** A function of the template, as a call resolves it. */
export interface TemplateFunction {
  /** The name the tree holds: `f`, or `f@2` for the second overload. */
  readonly name: string;
  readonly rname: string;
  readonly returns: SizedType;
  readonly parameters: readonly {
    readonly type: string;
    readonly qualifier: Qualifier;
    readonly arraySize?: number;
  }[];
}

/** What glslang's constant index check reads, shared by every expression parser of one stage. */
export interface IndexCheck {
  /** Off in a specialised parse: the default parse checks the same text against the default sizes. */
  readonly isOn: boolean;
  /** The sizes `arraySizes` gave with a specialisation constant expression (ParseContextBase.cpp:284). */
  readonly specialisedSizes: WeakSet<readonly number[]>;
}

/** What an expression sees: the names in scope, the struct and block types, and the functions. */
export interface TemplateScope {
  variable(name: string): TemplateVariable | undefined;
  members(type: string): readonly StructMember[] | undefined;
  functionsNamed(name: string): readonly TemplateFunction[];
}

/** Only a built-in may take a constructed sampler: glslang refuses it as a user call's argument. */
const isSamplerConstructor = (argument: Expression): boolean =>
  argument.kind === 'operator' && argument.op === 'OP_CONSTRUCT' && isOpaqueType(argument.type);

/** glslang's error for a call two overloads match equally well, from its selectFunction. */
const AMBIGUOUS_CALL = 'ambiguous best function under implicit type conversion';

/** Per argument, 0 where `candidate` takes it as is and 1 where it converts; nothing where it cannot. */
function conversionsOf(candidate: TemplateFunction, args: readonly Expression[]): number[] | undefined {
  if (candidate.parameters.length !== args.length) return undefined;
  const conversions: number[] = [];
  for (const [index, parameter] of candidate.parameters.entries()) {
    const arg = args[index]!;
    if ((parameter.arraySize ?? 0) !== arraySizeOf(arg)) return undefined;
    const isExact = canonicalType(arg.type) === canonicalType(parameter.type);
    if (!isExact && (parameter.qualifier !== 'in' || !convertsImplicitly(arg.type, parameter.type)))
      return undefined;
    conversions.push(isExact ? 0 : 1);
  }
  return conversions;
}

/** Whether `a` converts no argument `b` takes as is, and takes one as is that `b` converts. */
const isBetter = (a: readonly number[], b: readonly number[]): boolean =>
  a.every((conversion, index) => conversion <= b[index]!) &&
  a.some((conversion, index) => conversion < b[index]!);

/** The overload a call of `args` takes: the one no other viable overload matches as well (GLSL 4.60, 6.1). */
function resolvedUserCall(
  candidates: readonly TemplateFunction[],
  args: readonly Expression[]
): TemplateFunction | typeof AMBIGUOUS_CALL | undefined {
  const viable = candidates.flatMap((candidate) => {
    const conversions = conversionsOf(candidate, args);
    return conversions ? [{ candidate, conversions }] : [];
  });
  if (viable.length === 0) return undefined;
  // One pass finds the only overload that can beat every other, a second checks that it does.
  let best = viable[0]!;
  for (const other of viable) if (isBetter(other.conversions, best.conversions)) best = other;
  const isBest = viable.every((other) => other === best || isBetter(best.conversions, other.conversions));
  return isBest ? best.candidate : AMBIGUOUS_CALL;
}

/** The operators of each binary level, lowest precedence first (section 5.1). */
const BINARY_LEVELS: readonly (readonly string[])[] = [
  ['||'],
  ['^^'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '>', '<=', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%'],
];

const BINARY_OPS: Readonly<Record<string, string>> = {
  '||': 'OP_OR',
  '^^': 'OP_XOR',
  '&&': 'OP_AND',
  '|': 'OP_BIT_OR',
  '^': 'OP_BIT_XOR',
  '&': 'OP_BIT_AND',
  '==': 'OP_EQUAL',
  '!=': 'OP_NOT_EQUAL',
  '<': 'OP_LESS',
  '>': 'OP_GREATER',
  '<=': 'OP_LESS_EQUAL',
  '>=': 'OP_GREATER_EQUAL',
  '<<': 'OP_SHIFT_LEFT',
  '>>': 'OP_SHIFT_RIGHT',
  '+': 'OP_ADD',
  '-': 'OP_SUB',
  '*': 'OP_MUL',
  '/': 'OP_DIV',
  '%': 'OP_MOD',
};

const ASSIGN_OPS: Readonly<Record<string, string>> = {
  '=': 'OP_ASSIGN',
  '+=': 'OP_ASSIGN_ADD',
  '-=': 'OP_ASSIGN_SUB',
  '*=': 'OP_ASSIGN_MUL',
  '/=': 'OP_ASSIGN_DIV',
  '%=': 'OP_ASSIGN_MOD',
  '<<=': 'OP_ASSIGN_SHIFT_LEFT',
  '>>=': 'OP_ASSIGN_SHIFT_RIGHT',
  '&=': 'OP_ASSIGN_BIT_AND',
  '|=': 'OP_ASSIGN_BIT_OR',
  '^=': 'OP_ASSIGN_BIT_XOR',
};

/** The first letter of each of the three sets of names of a vector's components. */
const SCALAR_LETTERS = ['x', 'r', 's'];

const UNARY_OPS: Readonly<Record<string, string>> = {
  '-': 'OP_NEGATE',
  '!': 'OP_NOT',
  '~': 'OP_BIT_INVERT',
  '++': 'OP_INCREMENT',
  '--': 'OP_DECREMENT',
};

/** Each pass over a tree recurses once a level, so a deeper tree would pass the stack's limit. */
const DEPTH_REFUSAL = `the expression nests deeper than ${MAX_EXPRESSION_DEPTH} levels, which the port does not run`;

const DIMENSION_REFUSAL = `an array of more than ${MAX_ARRAY_DIMENSIONS} dimensions, which the port does not run`;

export class GlslExpressionParser {
  /** Each call's overload by its name, the overloads declared so far, and its argument types. */
  private readonly resolvedCalls = new Map<string, TemplateFunction>();

  /** The expressions open now, one inside another. */
  private nesting = 0;

  constructor(
    private readonly tokens: TemplateCursor,
    private readonly scope: TemplateScope,
    private readonly indexCheck: IndexCheck
  ) {}

  /** An expression with its assignments: section 5.17's `assignment_expression`. */
  expression(): Expression {
    return this.withinDepth(() => this.assignmentExpression());
  }

  /** `parse`'s expression, refused when brackets, assignments or operators nest it too deep. */
  private withinDepth(parse: () => Expression): Expression {
    if (this.nesting >= MAX_EXPRESSION_DEPTH) this.tokens.fail(DEPTH_REFUSAL);
    this.nesting += 1;
    try {
      const expression = parse();
      if (this.nesting === 1 && expressionDepth(expression) > MAX_EXPRESSION_DEPTH)
        this.tokens.fail(DEPTH_REFUSAL, expression.position);
      return expression;
    } finally {
      this.nesting -= 1;
    }
  }

  private assignmentExpression(): Expression {
    const target = this.conditional();
    const op = ASSIGN_OPS[this.tokens.peekText()];
    if (!op || this.tokens.peek()?.kind !== 'punctuator') return target;
    const operator = this.tokens.next();
    this.writable(target, operator);
    const value = this.expression();
    if (arraySizeOf(target) > 0 || this.scope.members(target.type)) {
      if (op !== 'OP_ASSIGN') this.tokens.fail('compound assignment needs a value type', operator.position);
      return {
        kind: 'whole assign',
        type: target.type,
        ...(arraySizeOf(target) > 0 ? { arraySize: arraySizeOf(target) } : {}),
        target,
        value,
        position: target.position,
      };
    }
    return this.assignment(op, target, value, operator);
  }

  /** A constant expression: an array size, a `case` label or a layout value. */
  constantInteger(): Expression {
    return this.withinDepth(() => this.conditional());
  }

  /** A layout value: a constant integer expression, folded to its constant where it folds (section 4.4). */
  layoutValue(): Expression {
    const expression = this.constantInteger();
    const value = constantScalar(expression, (name) => this.scope.variable(name)?.values);
    if (typeof value !== 'number') return expression;
    return { kind: 'constant', type: expression.type, values: [value], position: expression.position };
  }

  /** An array size: a constant integer expression greater than zero (section 4.1.9). */
  private arraySize(): Expression {
    const expression = this.constantInteger();
    const value = constantScalar(expression, (name) => this.scope.variable(name)?.values);
    if (typeof value !== 'number' || value <= 0)
      this.tokens.fail(
        'array size must be a constant integer expression greater than zero',
        expression.position
      );
    return expression;
  }

  /** A size glslang checks no index against: an expression, not a name, of a specialisation constant. */
  private isSpecialisedSize(size: Expression): boolean {
    return (
      size.kind !== 'variable' && constantScalar(size, (name) => this.frontEndConstant(name)) === undefined
    );
  }

  private assignment(op: string, target: Expression, value: Expression, operator: PpToken): Expression {
    if (op === 'OP_ASSIGN')
      return this.operator(op, [target, this.converted(value, target.type)], target.type);
    const binary = op.replace('OP_ASSIGN_', 'OP_');
    const typed = this.binaryTypes(binary, target, value, operator);
    const operand = typed.operands[1]!;
    return this.operator(op, [target, operand], target.type);
  }

  /** `c ? a : b`, whose branches convert to one type. */
  private conditional(): Expression {
    const condition = this.binary(0);
    if (!this.tokens.accept('?')) return condition;
    const then = this.expression();
    this.tokens.expect(':');
    const otherwise = this.expression();
    if (condition.type !== 'bool') this.tokens.fail('boolean expression expected', condition.position);
    const type = this.commonType(then, otherwise);
    return this.operator(
      'OP_SELECT_IF',
      [condition, this.converted(then, type), this.converted(otherwise, type)],
      type
    );
  }

  private binary(level: number): Expression {
    if (level === BINARY_LEVELS.length) return this.unary();
    let left = this.binary(level + 1);
    for (;;) {
      const text = this.tokens.peekText();
      if (!BINARY_LEVELS[level]!.includes(text) || this.tokens.peek()?.kind !== 'punctuator') return left;
      const operator = this.tokens.next();
      const right = this.binary(level + 1);
      const typed = this.binaryTypes(BINARY_OPS[text]!, left, right, operator);
      left = this.operator(BINARY_OPS[text]!, typed.operands, typed.type);
    }
  }

  /** The operands of a binary operator after their conversions, and its type (section 5.9). */
  private binaryTypes(
    op: string,
    left: Expression,
    right: Expression,
    operator: PpToken
  ): { operands: Expression[]; type: string } {
    const fail = () =>
      this.tokens.fail(
        `wrong operand types: no operation '${operator.text}' exists that takes a left-hand operand of type '${left.type}' and a right operand of type '${right.type}'`,
        operator.position
      );
    if (op === 'OP_EQUAL' || op === 'OP_NOT_EQUAL') {
      const type = this.commonType(left, right);
      return { operands: [this.converted(left, type), this.converted(right, type)], type: 'bool' };
    }
    if (op === 'OP_AND' || op === 'OP_OR' || op === 'OP_XOR') {
      if (left.type !== 'bool' || right.type !== 'bool') fail();
      return { operands: [left, right], type: 'bool' };
    }
    const a = glslShapeOf(left.type);
    const b = glslShapeOf(right.type);
    if (!a || !b) return fail();
    if (op === 'OP_SHIFT_LEFT' || op === 'OP_SHIFT_RIGHT') {
      if (
        !isIntegerScalar(a.scalar) ||
        !isIntegerScalar(b.scalar) ||
        isMatrixShape(a) ||
        (b.rows > 1 && b.rows !== a.rows)
      )
        fail();
      return { operands: [left, right], type: left.type };
    }
    const scalar = commonScalar(a.scalar, b.scalar);
    if (!scalar || scalar === 'bool') return fail();
    if (['OP_BIT_AND', 'OP_BIT_OR', 'OP_BIT_XOR', 'OP_MOD'].includes(op) && !isIntegerScalar(scalar)) fail();
    const operands = [
      this.converted(left, withScalar(a, scalar)),
      this.converted(right, withScalar(b, scalar)),
    ];
    if (['OP_LESS', 'OP_GREATER', 'OP_LESS_EQUAL', 'OP_GREATER_EQUAL'].includes(op)) {
      if (a.rows > 1 || b.rows > 1) fail();
      return { operands, type: 'bool' };
    }
    const shape = resultShape(op, a, b);
    if (!shape) return fail();
    return { operands, type: shapeName({ ...shape, scalar }) };
  }

  /** The type both values convert to, or a refusal. */
  private commonType(a: Expression, b: Expression): string {
    if (convertsImplicitly(b.type, a.type) && arraySizeOf(a) === arraySizeOf(b)) return a.type;
    if (convertsImplicitly(a.type, b.type) && arraySizeOf(a) === arraySizeOf(b)) return b.type;
    return this.tokens.fail(`cannot convert between '${a.type}' and '${b.type}'`, b.position);
  }

  private unary(): Expression {
    const token = this.tokens.peek();
    if (token?.kind === 'punctuator' && token.text === '+') {
      this.tokens.next();
      return this.withinDepth(() => this.unary());
    }
    const op = token?.kind === 'punctuator' ? UNARY_OPS[token.text] : undefined;
    if (!op) return this.postfix(this.primary());
    this.tokens.next();
    const operand = this.withinDepth(() => this.unary());
    if (op === 'OP_INCREMENT' || op === 'OP_DECREMENT') this.writable(operand, token!);
    this.takenBy(op, operand, token!);
    if (op === 'OP_NEGATE' && operand.kind === 'constant') return negated(operand, token!);
    return this.operator(op, [operand], operand.type);
  }

  /** glslang's unary check: `!` a bool scalar, `~` an integer, and a sign or a step any number. */
  private takenBy(op: string, operand: Expression, token: PpToken): void {
    const shape = glslShapeOf(operand.type);
    const takes =
      shape !== undefined &&
      (op === 'OP_NOT'
        ? shape.scalar === 'bool' && shape.rows === 1
        : op === 'OP_BIT_INVERT'
          ? isIntegerScalar(shape.scalar)
          : shape.scalar !== 'bool');
    if (!takes) this.tokens.fail(`wrong operand type for '${token.text}': '${operand.type}'`, token.position);
  }

  /** Fails unless `target` names storage the program may write, as glslang's l-value check does. */
  private writable(target: Expression, operator: PpToken): void {
    const root = storageOf(target);
    const variable = root.kind === 'variable' ? this.scope.variable(root.name) : undefined;
    if (!variable || variable.isConst || variable.isReadOnly)
      this.tokens.fail(`'${operator.text}' : l-value required`, operator.position);
  }

  private postfix(start: Expression): Expression {
    let node = start;
    for (;;) {
      const token = this.tokens.peek();
      if (token?.kind !== 'punctuator') return node;
      if (token.text === '[') node = this.indexed(node);
      else if (token.text === '.') node = this.member(node);
      else if (token.text === '++' || token.text === '--') {
        this.tokens.next();
        this.writable(node, token);
        const op = token.text === '++' ? 'OP_POST_INCREMENT' : 'OP_POST_DECREMENT';
        this.takenBy(op, node, token);
        node = this.operator(op, [node], node.type);
      } else return node;
    }
  }

  private indexed(owner: Expression): Expression {
    const open = this.tokens.expect('[');
    const index = this.expression();
    this.tokens.expect(']');
    if (index.type !== 'int' && index.type !== 'uint')
      this.tokens.fail('integer expression required', open.position);
    const constantIndex = constantScalar(index, (name) => this.frontEndConstant(name));
    if (this.indexCheck.isOn && typeof constantIndex === 'number')
      this.checkIndex(owner, constantIndex | 0, open.position);
    if (arraySizeOf(owner) > 0) {
      const { type, arraySize } = elementOf(owner.type);
      return {
        kind: 'array element',
        type,
        array: owner,
        index,
        position: owner.position,
        ...(arraySize !== undefined ? { arraySize } : {}),
      };
    }
    const shape = glslShapeOf(owner.type);
    if (!shape || isScalarShape(shape)) this.tokens.fail(`'${owner.type}' cannot be indexed`, open.position);
    const type = isMatrixShape(shape)
      ? shapeName({ scalar: shape.scalar, columns: 1, rows: shape.rows })
      : shapeName({ ...shape, rows: 1 });
    return {
      kind: 'operator',
      type,
      op: 'OP_INDEX',
      row: namedRow('OP_INDEX'),
      operands: [owner, index],
      position: owner.position,
    };
  }

  private frontEndConstant(name: string): readonly Scalar[] | undefined {
    const variable = this.scope.variable(name);
    return variable?.isSpecialization ? undefined : variable?.values;
  }

  /** glslang's `checkIndex` (ParseContextBase.cpp:282). */
  private checkIndex(owner: Expression, index: number, position: SourcePosition): void {
    const fail = (message: string) => {
      throw new ShadingLanguageError(`'[' :  ${message} '${index}'`, position);
    };
    if (index < 0) fail('index out of range');
    const arraySize = arraySizeOf(owner);
    if (arraySize > 0) {
      const isChecked = arraySize !== RUNTIME_SIZED && !this.hasSpecialisedSize(owner);
      if (isChecked && index >= arraySize) fail('array index out of range');
      return;
    }
    const shape = glslShapeOf(owner.type);
    if (!shape) return;
    if (isMatrixShape(shape)) {
      if (index >= shape.columns) fail('matrix index out of range');
    } else if (!isScalarShape(shape) && index >= shape.rows) fail('vector index out of range');
  }

  /** Whether the array `owner` indexes, or one it is an element of, was declared with a specialised size. */
  private hasSpecialisedSize(owner: Expression): boolean {
    if (owner.kind === 'variable') return this.scope.variable(owner.name)?.isSpecialisedSize === true;
    if (owner.kind === 'field') {
      const members = this.scope.members(owner.owner.type);
      return members?.[memberIndexOf(members, owner.name)]?.isSpecialisedSize === true;
    }
    if (owner.kind === 'operator' && owner.op === 'OP_INDEX')
      return this.hasSpecialisedSize(owner.operands[0]!);
    return false;
  }

  private member(owner: Expression): Expression {
    this.tokens.expect('.');
    const name = this.tokens.identifier();
    if (arraySizeOf(owner) > 0) {
      if (name.text !== 'length') this.tokens.fail('an array has only the method length()', name.position);
      this.tokens.expect('(');
      this.tokens.expect(')');
      return { kind: 'array length', type: 'int', array: owner, position: name.position };
    }
    const members = this.scope.members(owner.type);
    if (members) {
      const member = members[memberIndexOf(members, name.text)];
      if (!member) this.tokens.fail(`no such field in structure: ${name.text}`, name.position);
      return {
        kind: 'field',
        type: member.type,
        owner,
        name: name.text,
        position: owner.position,
        ...(member.arraySize !== undefined ? { arraySize: member.arraySize } : {}),
      };
    }
    if (name.text === 'length' && this.tokens.peekText() === '(') return this.lengthMethod(owner, name);
    const shape = glslShapeOf(owner.type);
    if (shape?.columns === 1 && shape.rows === 1) return this.scalarSwizzle(owner, name, shape);
    const swizzle =
      shape && isSixteenBit(shape.scalar)
        ? sixteenBitSwizzle(owner, name.text, shape)
        : swizzled(owner, name.text);
    if (typeof swizzle === 'string')
      this.tokens.fail(`illegal vector field selection: ${name.text}`, name.position);
    return swizzle;
  }

  /** `v.length()` of a vector or a matrix: a constant, as glslang folds it (section 5.5). */
  private lengthMethod(owner: Expression, name: PpToken): Expression {
    this.tokens.expect('(');
    this.tokens.expect(')');
    const length = lengthOf(owner.type);
    if (length < 2) this.tokens.fail(`'${owner.type}' has no method length()`, name.position);
    return { kind: 'constant', type: 'int', values: [length], position: name.position };
  }

  /** Section 5.5. The tree holds the vector's constructor, which glslang compiles to the same instruction. */
  private scalarSwizzle(owner: Expression, name: PpToken, shape: GlslShape): Expression {
    const letters = name.text;
    if (letters.length > 4 || !SCALAR_LETTERS.some((letter) => [...letters].every((each) => each === letter)))
      this.tokens.fail(`illegal vector field selection: ${letters}`, name.position);
    if (letters.length === 1) return owner;
    const type = shapeName({ ...shape, rows: letters.length });
    const row = constructorRow(type, [owner.type]);
    return { kind: 'operator', type, op: 'OP_CONSTRUCT', row, operands: [owner], position: owner.position };
  }

  private primary(): Expression {
    const token = this.tokens.next();
    if (token.kind === 'number')
      return numberConstant(token, (reason) => this.tokens.fail(reason, token.position));
    if (token.kind === 'punctuator' && token.text === '(') {
      const inner = this.expression();
      this.tokens.expect(')');
      return inner;
    }
    if (token.kind !== 'identifier') this.tokens.fail('syntax error', token.position);
    if (token.text === 'true' || token.text === 'false')
      return { kind: 'constant', type: 'bool', values: [token.text === 'true'], position: token.position };
    if (isTypeKeyword(token.text)) return this.construction(token);
    if (this.tokens.peekText() === '[' && this.scope.members(token.text))
      return this.arrayConstruction(token.text, token.position);
    if (this.tokens.peekText() === '(') return this.call(token);
    const found = this.scope.variable(token.text);
    if (!found)
      this.tokens.fail(unportedRefusal(token.text) ?? `undeclared identifier: ${token.text}`, token.position);
    return {
      kind: 'variable',
      type: found.type,
      name: token.text,
      position: token.position,
      ...(found.arraySize !== undefined ? { arraySize: found.arraySize } : {}),
      ...(found.isConst ? { isConst: true } : {}),
    };
  }

  /** `vec3(a, b)`, `sampler2D(t, s)`, or an array constructor `float[](a, b)` (section 5.4). */
  private construction(typeToken: PpToken): Expression {
    const type = canonicalType(typeToken.text);
    if (this.tokens.peekText() === '[') return this.arrayConstruction(type, typeToken.position);
    const args = this.argumentList();
    if (
      !isOpaqueType(type) &&
      !constructs(
        type,
        args.map((arg) => arg.type)
      )
    )
      this.tokens.fail(`constructor cannot take these arguments: ${type}`, typeToken.position);
    const row = constructorRow(
      type,
      args.map((arg) => arg.type)
    );
    return { kind: 'operator', type, op: 'OP_CONSTRUCT', row, operands: args, position: typeToken.position };
  }

  /** `float[](a, b)`, `S[2](a, b)` or `float[2][3](a, b)`: each element is an array of the later sizes. */
  private arrayConstruction(base: string, position: SourcePosition): Expression {
    const [size = RUNTIME_SIZED, ...innerSizes] = this.arraySizes();
    if (innerSizes.includes(RUNTIME_SIZED)) this.tokens.fail('array size required', position);
    const element = arrayOf(base, innerSizes);
    const elements = this.argumentList().map((argument) =>
      element.arraySize === undefined ? this.converted(argument, base) : this.sameArray(argument, element)
    );
    if (size !== RUNTIME_SIZED && size !== elements.length) {
      const declared = typeName(arrayOf(base, [size, ...innerSizes]).type, size);
      this.tokens.fail(
        `array constructor of ${declared} takes ${size} elements, found ${elements.length}`,
        position
      );
    }
    return {
      kind: 'array construct',
      type: arrayOf(base, [elements.length, ...innerSizes]).type,
      arraySize: elements.length,
      elements,
      position,
    };
  }

  /** `value`, an array of `element`: an array converts to no other type (GLSL 4.60, 4.1.10). */
  private sameArray(value: Expression, element: SizedType): Expression {
    const valueType = { type: value.type, arraySize: arraySizeOf(value) };
    if (!isSameType(valueType, element))
      this.tokens.fail(
        `cannot convert from '${typeName(valueType.type, valueType.arraySize)}' to '${typeName(element.type, element.arraySize ?? 0)}'`,
        value.position
      );
    return value;
  }

  /** The sizes of `[n][m]`, outermost first, with `RUNTIME_SIZED` for `[]`. */
  arraySizes(): number[] {
    const sizes: number[] = [];
    while (this.tokens.accept('[')) {
      if (sizes.length === MAX_ARRAY_DIMENSIONS) this.tokens.fail(DIMENSION_REFUSAL);
      if (this.tokens.peekText() === ']') sizes.push(RUNTIME_SIZED);
      else {
        const size = this.arraySize();
        if (this.isSpecialisedSize(size)) this.indexCheck.specialisedSizes.add(sizes);
        sizes.push(constantScalar(size, (name) => this.scope.variable(name)?.values) as number);
      }
      this.tokens.expect(']');
    }
    return sizes;
  }

  private argumentList(): Expression[] {
    this.tokens.expect('(');
    const args: Expression[] = [];
    if (this.tokens.accept(')')) return args;
    if (this.tokens.peekText() === 'void' && this.tokens.peekText(1) === ')') {
      this.tokens.next();
      this.tokens.next();
      return args;
    }
    for (;;) {
      args.push(this.expression());
      if (this.tokens.accept(')')) return args;
      this.tokens.expect(',');
    }
  }

  /** A struct's constructor, a call of a function of the template, or of a built-in. */
  private call(name: PpToken): Expression {
    const args = this.argumentList();
    const members = this.scope.members(name.text);
    if (members) {
      if (args.length !== members.length)
        this.tokens.fail(`wrong number of arguments for ${name.text}`, name.position);
      const operands = members.map((member, index) => this.converted(args[index]!, member.type));
      return {
        kind: 'operator',
        type: name.text,
        op: 'OP_STRUCT',
        row: namedRow('OP_STRUCT'),
        operands,
        position: name.position,
      };
    }
    const user = this.scope.functionsNamed(name.text);
    if (user.length > 0) return this.userCall(name, user, args);
    const written = writtenArguments(name.text);
    const row = resolvedOverload(
      builtInOverloads(name.text),
      args.map((arg) => arg.type),
      written
    );
    if (!row)
      this.tokens.fail(
        unportedRefusal(name.text) ??
          `no matching overloaded function found: ${name.text}(${args.map((arg) => arg.type).join(', ')})`,
        name.position
      );
    const operands = args.map((arg, index) =>
      written.has(index) ? arg : this.converted(arg, row.args![index]!)
    );
    return builtInCall(name.text, row, operands, name.position);
  }

  private userCall(
    name: PpToken,
    candidates: readonly TemplateFunction[],
    args: readonly Expression[]
  ): Expression {
    const constructed = args.find(isSamplerConstructor);
    if (constructed)
      this.tokens.fail(
        "'call argument' : sampler constructor must appear at point of use",
        constructed.position
      );
    // The count in the key: a later declaration can give a call an exact match it lacked.
    const key = `${name.text}#${candidates.length}(${args.map((arg) => `${canonicalType(arg.type)}[${arraySizeOf(arg)}]`).join(',')})`;
    const chosen = this.resolvedCalls.get(key) ?? this.resolvedCall(candidates, args, name);
    if (!chosen) this.tokens.fail(`no matching overloaded function found: ${name.text}`, name.position);
    this.resolvedCalls.set(key, chosen);
    const call: CallNode = {
      kind: 'operator',
      op: 'OP_CALL',
      row: namedRow('OP_CALL'),
      function: chosen.name,
      rname: chosen.rname,
      qualifiers: chosen.parameters.map((parameter) => parameter.qualifier),
      type: chosen.returns.type,
      ...(chosen.returns.arraySize !== undefined ? { arraySize: chosen.returns.arraySize } : {}),
      operands: args.map((arg, index) => this.converted(arg, chosen.parameters[index]!.type)),
      position: name.position,
    };
    return call;
  }

  private resolvedCall(
    candidates: readonly TemplateFunction[],
    args: readonly Expression[],
    name: PpToken
  ): TemplateFunction | undefined {
    spendCompileWork(candidates.length, name.position);
    const chosen = resolvedUserCall(candidates, args);
    if (chosen === AMBIGUOUS_CALL) this.tokens.fail(`'${name.text}' : ${AMBIGUOUS_CALL}`, name.position);
    return chosen;
  }

  /** The value of an initialiser list of `declared`, from its parts, each of its own type already. */
  constructed(declared: SizedType, parts: readonly Expression[], position: SourcePosition): Expression {
    const { type, arraySize } = declared;
    if (arraySize !== undefined) {
      if (arraySize !== RUNTIME_SIZED && parts.length !== arraySize)
        this.tokens.fail(`expected ${arraySize} initialisers for the array, found ${parts.length}`, position);
      return { kind: 'array construct', type, arraySize: parts.length, elements: parts, position };
    }
    const members = this.scope.members(type);
    const expected = members?.length ?? lengthOf(type);
    if (parts.length !== expected)
      this.tokens.fail(`expected ${expected} initialisers for ${type}, found ${parts.length}`, position);
    if (members)
      return {
        kind: 'operator',
        type,
        op: 'OP_STRUCT',
        row: namedRow('OP_STRUCT'),
        operands: parts,
        position,
      };
    const row = constructorRow(
      type,
      parts.map((part) => part.type)
    );
    return { kind: 'operator', type, op: 'OP_CONSTRUCT', row, operands: parts, position };
  }

  /** `value` as `type`: itself, or the constructor its implicit conversion is. */
  converted(value: Expression, type: string): Expression {
    if (canonicalType(value.type) === canonicalType(type)) return value;
    if (!convertsImplicitly(value.type, type))
      this.tokens.fail(`cannot convert from '${value.type}' to '${type}'`, value.position);
    const row = constructorRow(type, [value.type]);
    return {
      kind: 'operator',
      type: canonicalType(type),
      op: 'OP_CONSTRUCT',
      row,
      operands: [value],
      position: value.position,
    };
  }

  private operator(op: string, operands: readonly Expression[], type: string): OperatorNode {
    const row = operatorRow(
      op,
      operands.map((operand) => operand.type),
      type
    );
    return {
      kind: 'operator',
      type: canonicalType(type),
      op,
      row,
      operands,
      position: operands[0]!.position,
    };
  }
}

/** A negation is exact, so the printed text keeps a ternary's part as the template has it. */
function negated(constant: ConstantNode, token: PpToken): ConstantNode {
  const values = constant.values.map((value) =>
    constant.type === 'int'
      ? -(value as number) | 0
      : constant.type === 'uint'
        ? -(value as number) >>> 0
        : -(value as number)
  );
  return { ...constant, values, position: token.position };
}

/** The shape of an arithmetic result over operands of one scalar kind, or nothing for none. */
function resultShape(op: string, a: GlslShape, b: GlslShape): Omit<GlslShape, 'scalar'> | undefined {
  if (op === 'OP_MUL' && (isMatrixShape(a) || isMatrixShape(b)) && !isScalarShape(a) && !isScalarShape(b)) {
    if (isMatrixShape(a) && isMatrixShape(b))
      return a.columns === b.rows ? { columns: b.columns, rows: a.rows } : undefined;
    if (isMatrixShape(a)) return a.columns === b.rows ? { columns: 1, rows: a.rows } : undefined;
    return a.rows === b.rows ? { columns: 1, rows: b.columns } : undefined;
  }
  if (isScalarShape(a)) return b;
  if (isScalarShape(b)) return a;
  return a.columns === b.columns && a.rows === b.rows ? a : undefined;
}

/** Whether `type` constructs from `args` (section 5.4.1 and 5.4.2): one scalar, or enough components. */
function constructs(type: string, args: readonly string[]): boolean {
  const target = glslShapeOf(type);
  if (!target) return false;
  const shapes = args.map(glslShapeOf);
  if (shapes.some((shape) => !shape) || shapes.length === 0) return false;
  if (shapes.length === 1) return true;
  const needed = laneCountOf(target);
  let total = 0;
  for (const [index, shape] of shapes.entries()) {
    if (total >= needed) return false;
    if (isMatrixShape(target) && isMatrixShape(shape!)) return false;
    total += laneCountOf(shape!);
    if (index === shapes.length - 1) return total >= needed;
  }
  return false;
}

export function builtInCall(
  name: string,
  row: InstructionRow,
  operands: readonly Expression[],
  position: SourcePosition
): CallNode {
  return {
    kind: 'operator',
    op: 'OP_CALL',
    row,
    function: name,
    rname: name,
    qualifiers: operands.map(() => 'in'),
    type: row.returns!,
    operands,
    position,
  };
}

/** A literal as glslang reads it: decimal, octal or hexadecimal integers, floats with a suffix. */
function numberConstant(token: PpToken, fail: (reason: string) => never): ConstantNode {
  const text = token.text;
  const integer = /^(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9]\d*)([uU]?)$/.exec(text);
  if (integer) {
    const digits = integer[1]!;
    const value =
      digits.startsWith('0x') || digits.startsWith('0X')
        ? Number.parseInt(digits, 16)
        : /^0\d/.test(digits)
          ? Number.parseInt(digits, 8)
          : Number(digits);
    if (value > 0xffffffff) fail('integer constant overflow');
    const isUnsigned = integer[2] !== '';
    return constant(isUnsigned ? 'uint' : 'int', isUnsigned ? value >>> 0 : value | 0, token);
  }
  const float = /^(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)([fF]|lf|LF|hf|HF)?$/.exec(text);
  if (!float) return fail(`bad numeric literal: ${text}`);
  // A double, as glslang holds a literal: it folds constant expressions in double precision.
  const type = /^h/i.test(float[2] ?? '') ? 'float16_t' : 'float';
  return constant(type, Number(float[1]), token);
}

/** The variable an element, a field, a component or a swizzle of `target` reads from. */
function storageOf(target: Expression): Expression {
  if (target.kind === 'array element') return storageOf(target.array);
  if (target.kind === 'field' || target.kind === 'member') return storageOf(target.owner);
  if (target.kind === 'operator' && target.op === 'OP_INDEX') return storageOf(target.operands[0]!);
  return target;
}

const constant = (type: string, value: Scalar, token: PpToken): ConstantNode => ({
  kind: 'constant',
  type,
  values: [value],
  position: token.position,
});

/** Names the same row as the float vector's swizzle: Godot's language has no 16-bit types. */
function sixteenBitSwizzle(owner: Expression, letters: string, shape: GlslShape): MemberNode | string {
  const swizzle = swizzled({ ...owner, type: withScalar(shape, 'float') } as Expression, letters);
  if (typeof swizzle === 'string') return swizzle;
  return { ...swizzle, owner, type: withScalar({ ...shape, rows: letters.length }, shape.scalar) };
}
