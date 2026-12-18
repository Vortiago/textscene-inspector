import type { SourcePosition } from '../language/shadingLanguageError.js';
import type {
  Argument,
  BlockNode,
  CallNode,
  ConstantNode,
  ControlFlowNode,
  DeclarationNode,
  Expression,
  Flow,
  FunctionNode,
  Qualifier,
  Scalar,
  Statement,
  StructMember,
  StructNode,
  VariableNode,
} from '../language/shaderTree.js';
import { arraySizeOf, isCall, withExpressionsMapped } from '../language/treeWalk.js';
import { NameScope } from '../language/nameScope.js';
import { MAX_STATEMENT_DEPTH } from '../language/expressionLimits.js';
import { recursiveCall } from './recursiveCall.js';
import { isRadianceCall, radianceCall } from './radianceCalls.js';
import { STAGE_VARIABLES } from './glslBuiltIns.js';
import {
  convertsImplicitly,
  arrayOf,
  canonicalType,
  elementOf,
  initialiserPart,
  isTypeKeyword,
  type SizedType,
} from './glslTypes.js';
import { constantScalar } from './constantValue.js';
import { namedRow } from './glslRows.js';
import {
  GlslExpressionParser,
  RUNTIME_SIZED,
  type TemplateFunction,
  type IndexCheck,
  type TemplateScope,
  type TemplateVariable,
} from './parseGlslExpression.js';
import type { PpToken } from './ppScanner.js';
import type { CompiledMaterial } from './link.js';
import { preprocess, type Preprocessed } from './preprocess.js';
import type { StageName } from './stages.js';
import { TemplateCursor } from './templateCursor.js';
import type {
  BlockMember,
  GlobalDeclarator,
  GlobalNode,
  GlobalQualifiers,
  InterfaceBlockNode,
  LayoutEntry,
  SlotNode,
  TemplateDeclaration,
  TemplateStageNode,
} from './templateTree.js';
import { unportedRefusal } from './unportedGlsl.js';

/** With `material` in the slots, or the slots kept for a template read on its own. */
export function parseTemplateStage(
  stage: StageName,
  preprocessed: Preprocessed,
  material?: CompiledMaterial,
  specialisation?: ReadonlyMap<number, Scalar>
): TemplateStageNode {
  const tokens = new TemplateCursor(preprocessed.tokens);
  const declarations = new TemplateParser(stage, tokens, material, specialisation).declarations();
  return { kind: 'template stage', stage, directives: preprocessed.directives, declarations };
}

const LABEL_WORDS = new Set(['case', 'default']);

/** The selector types a `switch` takes (GLSL 4.60, 6.2). */
const SWITCH_TYPES = new Set(['int', 'uint']);

/** What ends a label's statements: the next label, or the end of the switch. */
const LABEL_ENDS = new Set([...LABEL_WORDS, '}']);

/** The qualifier words of GLSL 4.50 that stand before a type (section 4.3 to 4.10). */
const QUALIFIER_WORDS = new Set([
  'const',
  'in',
  'out',
  'inout',
  'uniform',
  'buffer',
  'shared',
  'attribute',
  'varying',
  'centroid',
  'sample',
  'patch',
  'flat',
  'smooth',
  'noperspective',
  'invariant',
  'precise',
  'highp',
  'mediump',
  'lowp',
  'coherent',
  'volatile',
  'restrict',
  'readonly',
  'writeonly',
]);

const PRECISIONS = new Set(['highp', 'mediump', 'lowp']);

/** The macros defined at a slot, which the preprocessor writes on the slot's token. */
type SlotMacros = PpToken['macros'];

/** A variable of a block, a function or a stage, and its constant lanes for a `const` with a value. */
interface ScopeEntry extends TemplateVariable {
  readonly values?: readonly Scalar[];
}

const WORKGROUP_AXES: readonly string[] = ['local_size_x', 'local_size_y', 'local_size_z'];

type Scope = NameScope<ScopeEntry>;

const STATEMENT_DEPTH_REFUSAL = `the statements nest deeper than ${MAX_STATEMENT_DEPTH} levels, which the port does not run`;

class TemplateParser implements TemplateScope {
  private readonly globals: Scope = new NameScope();
  private scope: Scope;
  private readonly structs = new Map<string, readonly StructMember[]>();
  private readonly functions = new Map<string, TemplateFunction[]>();
  /** Each overload's name by its signature: the name and the type and array size of each parameter. */
  private readonly overloadNames = new Map<string, string>();
  private readonly expressions: GlslExpressionParser;
  private readonly indexCheck: IndexCheck;
  /** The sizes the `in` layouts give so far; nothing once one gives a size that is not a constant. */
  private workgroupSize: Scalar[] | undefined = [1, 1, 1];
  private isWorkgroupSpecialised = false;
  /** The statements open now, one inside another. */
  private statementNesting = 0;

  constructor(
    private readonly stage: StageName,
    private readonly tokens: TemplateCursor,
    private readonly material?: CompiledMaterial,
    /** Replaces the default of each `constant_id` constant, by id, before an array size reads it. */
    private readonly specialisation?: ReadonlyMap<number, Scalar>
  ) {
    for (const [name, variable] of Object.entries(STAGE_VARIABLES[stage]))
      this.globals.declare(name, variable);
    this.scope = this.globals.child();
    this.indexCheck = { isOn: !specialisation, specialisedSizes: new WeakSet() };
    this.expressions = new GlslExpressionParser(tokens, this, this.indexCheck);
  }

  variable(name: string): TemplateVariable | undefined {
    return this.scope.find(name);
  }

  members(type: string): readonly StructMember[] | undefined {
    return this.structs.get(type);
  }

  functionsNamed(name: string): readonly TemplateFunction[] {
    return this.functions.get(name) ?? [];
  }

  /** The type the function being parsed returns; written only by functionBody. */
  private returns: SizedType = { type: 'void' };
  private constantLanes = (name: string) => this.scope.find(name)?.values;

  declarations(): TemplateDeclaration[] {
    const declarations: TemplateDeclaration[] = [];
    while (!this.tokens.isAtEnd()) {
      const token = this.tokens.current();
      if (token.kind === 'slot') {
        this.tokens.next();
        if (this.material && token.slot!.kind === 'GLOBALS') {
          this.declareGlobalIndices();
          declarations.push(
            ...this.linkedVaryings(),
            // eslint-disable-next-line work/nested-loop-spends-work -- runs at the one GLOBALS slot of a template.
            ...this.material.globals.map((global) => this.linkedGlobal(global, token.macros))
          );
        } else declarations.push({ kind: 'slot', slot: token.slot!, position: token.position });
        continue;
      }
      if (this.tokens.accept(';')) continue;
      declarations.push(...this.declaration());
    }
    const recursion = recursiveCall(declarations);
    if (recursion)
      this.tokens.fail(`Recursion detected: a call of ${recursion.rname} reaches itself`, recursion.position);
    return declarations;
  }

  /** `gl_WorkGroupSize` folds while the `in` layouts give each size, by literal or specialisation id. */
  private bindWorkgroupSize({ layout, words }: GlobalQualifiers): void {
    if (this.stage !== 'compute' || !words.includes('in') || !this.workgroupSize) return;
    for (const { name, value } of layout) {
      if (!name.startsWith('local_size_') || name.endsWith('_id')) continue;
      const axis = WORKGROUP_AXES.indexOf(name);
      const size = axis === -1 || !value ? undefined : constantScalar(value, this.constantLanes);
      if (typeof size !== 'number') return this.unbindWorkgroupSize();
      this.workgroupSize[axis] = size;
    }
    for (const { name, value } of layout) {
      const axis = WORKGROUP_AXES.indexOf(name.replace(/_id$/, ''));
      if (!name.endsWith('_id') || axis === -1 || value?.kind !== 'constant') continue;
      this.isWorkgroupSpecialised = true;
      this.workgroupSize[axis] =
        this.specialisation?.get(Number(value.values[0])) ?? this.workgroupSize[axis]!;
    }
    const variable = STAGE_VARIABLES.compute.gl_WorkGroupSize!;
    const values = [...this.workgroupSize];
    this.globals.declare(
      'gl_WorkGroupSize',
      this.isWorkgroupSpecialised ? { ...variable, values, isSpecialization: true } : { ...variable, values }
    );
  }

  private unbindWorkgroupSize(): void {
    this.workgroupSize = undefined;
    this.globals.declare('gl_WorkGroupSize', STAGE_VARIABLES.compute.gl_WorkGroupSize!);
  }

  /** One declaration, or a struct and the globals of its type: `struct S { ... } s;`. */
  private declaration(): TemplateDeclaration[] {
    const position = this.tokens.position();
    if (this.tokens.peekText() === 'precision') return [this.precision(position)];
    if (this.tokens.peekText() === 'struct') {
      const struct = this.struct();
      if (this.tokens.accept(';')) return [struct];
      return [struct, this.global({ layout: [], words: [] }, struct.name, position)];
    }
    const qualifiers = this.qualifiers();
    if (this.tokens.accept(';')) {
      this.bindWorkgroupSize(qualifiers);
      return [{ kind: 'default layout', qualifiers, position }];
    }
    const next = this.tokens.current();
    if (next.kind === 'identifier' && this.tokens.peekText(1) === '{' && !this.structs.has(next.text))
      return [this.interfaceBlock(qualifiers, position)];
    if (qualifiers.words.includes('invariant') && !this.isTypeStart())
      return [this.invariant(qualifiers, position)];
    const type = this.typeName();
    const typeSizes = this.expressions.arraySizes();
    if (this.tokens.peek()?.kind === 'identifier' && this.tokens.peekText(1) === '(')
      return [this.functionDeclaration(arrayOf(type, typeSizes), position)];
    return [this.global(qualifiers, type, position, typeSizes)];
  }

  /** `invariant gl_Position;`: names declared before, made invariant (section 4.8.1). */
  private invariant(qualifiers: GlobalQualifiers, position: SourcePosition): TemplateDeclaration {
    if (qualifiers.layout.length > 0 || qualifiers.words.length > 1) this.tokens.fail('expected a type');
    const names: string[] = [];
    for (;;) {
      const name = this.tokens.identifier();
      if (!this.scope.find(name.text)) this.tokens.fail(`undeclared identifier: ${name.text}`, name.position);
      names.push(name.text);
      if (this.tokens.accept(';')) return { kind: 'invariant', names, position };
      this.tokens.expect(',');
    }
  }

  private precision(position: SourcePosition): TemplateDeclaration {
    this.tokens.expect('precision');
    const precision = this.tokens.identifier().text;
    const type = this.tokens.identifier().text;
    this.tokens.expect(';');
    return { kind: 'precision', precision, type, position };
  }

  /** `layout(...)` and the qualifier words, in the order of the text. */
  private qualifiers(): GlobalQualifiers {
    const layout: LayoutEntry[] = [];
    const words: string[] = [];
    for (;;) {
      const text = this.tokens.peekText();
      if (text === 'layout') {
        this.tokens.next();
        layout.push(...this.layoutEntries());
      } else if (QUALIFIER_WORDS.has(text) && this.tokens.peek()?.kind === 'identifier') {
        words.push(this.tokens.next().text);
      } else return { layout, words };
    }
  }

  private layoutEntries(): LayoutEntry[] {
    this.tokens.expect('(');
    const entries: LayoutEntry[] = [];
    for (;;) {
      // glslang lower-cases a layout identifier before it reads it (ParseHelper.cpp:5614).
      const name = this.tokens.identifier().text.toLowerCase();
      if (this.tokens.accept('=')) entries.push({ name, value: this.expressions.layoutValue() });
      else entries.push({ name });
      if (this.tokens.accept(')')) return entries;
      this.tokens.expect(',');
    }
  }

  /** A type name: a GLSL type keyword or a struct's name. */
  private typeName(): string {
    const token = this.tokens.identifier();
    if (isTypeKeyword(token.text)) return canonicalType(token.text);
    if (this.structs.has(token.text)) return token.text;
    return this.tokens.fail(
      unportedRefusal(token.text) ?? `expected a type, found ${token.text}`,
      token.position
    );
  }

  private isTypeStart(): boolean {
    const text = this.tokens.peekText();
    return this.tokens.peek()?.kind === 'identifier' && (isTypeKeyword(text) || this.structs.has(text));
  }

  private struct(): StructNode {
    const position = this.tokens.expect('struct').position;
    const name = this.tokens.identifier().text;
    this.tokens.expect('{');
    const members = this.memberList()
      .filter((member): member is BlockMember => member.kind === 'block member')
      .map(({ name: member, type, arraySize, isSpecialisedSize }) => ({
        name: member,
        type,
        ...(arraySize !== undefined ? { arraySize } : {}),
        ...(isSpecialisedSize ? { isSpecialisedSize } : {}),
      }));
    this.structs.set(name, members);
    return { kind: 'struct', name, members, position };
  }

  /** The members up to `}`, each with its qualifiers, and the slot of a material's uniforms. */
  private memberList(): (BlockMember | SlotNode)[] {
    const members: (BlockMember | SlotNode)[] = [];
    for (;;) {
      const token = this.tokens.peek();
      if (token?.kind === 'slot') {
        this.tokens.next();
        members.push({ kind: 'slot', slot: token.slot!, position: token.position });
        continue;
      }
      if (this.tokens.accept('}')) return members;
      const qualifiers = this.qualifiers();
      const base = this.typeName();
      const typeSizes = this.expressions.arraySizes();
      for (;;) {
        const name = this.tokens.identifier();
        const { type, arraySize, isSpecialisedSize } = this.declared(base, typeSizes);
        members.push({
          kind: 'block member',
          name: name.text,
          type,
          qualifiers,
          position: name.position,
          ...(arraySize !== undefined ? { arraySize } : {}),
          ...(isSpecialisedSize ? { isSpecialisedSize } : {}),
          ...(arraySize === RUNTIME_SIZED ? { isRuntimeSized: true } : {}),
        });
        if (this.tokens.accept(';')) break;
        this.tokens.expect(',');
      }
    }
  }

  /** The type of a name of `base` with the sizes after the name, then `typeSizes` after the type. */
  private declared(
    base: string,
    typeSizes: readonly number[] = []
  ): SizedType & { isSpecialisedSize?: true } {
    const nameSizes = this.expressions.arraySizes();
    const { specialisedSizes } = this.indexCheck;
    const declared = arrayOf(base, [...nameSizes, ...typeSizes]);
    const isSpecialisedSize = specialisedSizes.has(nameSizes) || specialisedSizes.has(typeSizes);
    return isSpecialisedSize ? { ...declared, isSpecialisedSize } : declared;
  }

  private interfaceBlock(qualifiers: GlobalQualifiers, position: SourcePosition): InterfaceBlockNode {
    const blockName = this.tokens.identifier().text;
    this.tokens.expect('{');
    const members = this.memberList();
    if (members.length === 0) this.tokens.fail('syntax error, unexpected RIGHT_BRACE');
    const fields = members.filter((member): member is BlockMember => member.kind === 'block member');
    const instance = this.tokens.peek()?.kind === 'identifier' ? this.tokens.next().text : undefined;
    const arraySize = instance ? this.declared(blockName).arraySize : undefined;
    this.tokens.expect(';');
    if (instance) {
      this.structs.set(blockName, fields);
      this.globals.declare(instance, {
        type: blockName,
        ...(arraySize !== undefined ? { arraySize } : {}),
        ...(isReadOnlyStorage(qualifiers) ? { isReadOnly: true } : {}),
      });
    } else
      for (const field of fields)
        this.globals.declare(field.name, {
          type: field.type,
          ...(field.arraySize !== undefined ? { arraySize: field.arraySize } : {}),
          ...(field.isSpecialisedSize ? { isSpecialisedSize: true } : {}),
          ...(isReadOnlyStorage(qualifiers) || isReadOnlyStorage(field.qualifiers)
            ? { isReadOnly: true }
            : {}),
        });
    return {
      kind: 'interface block',
      qualifiers,
      blockName,
      members,
      position,
      ...(instance ? { instanceName: instance } : {}),
      ...(arraySize !== undefined ? { arraySize } : {}),
    };
  }

  private global(
    qualifiers: GlobalQualifiers,
    base: string,
    position: SourcePosition,
    typeSizes = this.expressions.arraySizes()
  ): TemplateDeclaration {
    const flags = {
      isConst: qualifiers.words.includes('const'),
      isReadOnly: isReadOnlyStorage(qualifiers),
      specialised: this.specialisedValue(qualifiers),
      isSpecialization: qualifiers.layout.some((entry) => entry.name === 'constant_id'),
    };
    const { type, declarators } = this.declarators(base, typeSizes, flags, this.globals);
    return { kind: 'global', qualifiers, type, declarators, position };
  }

  private specialisedValue(qualifiers: GlobalQualifiers): Scalar | undefined {
    const id = qualifiers.layout.find((entry) => entry.name === 'constant_id')?.value;
    return id?.kind === 'constant' ? this.specialisation?.get(Number(id.values[0])) : undefined;
  }

  /** The names of one declaration of `base` up to its `;`, each set in `scope`. */
  private declarators(
    base: string,
    typeSizes: readonly number[],
    {
      isConst,
      isReadOnly,
      specialised,
      isSpecialization,
    }: {
      readonly isConst: boolean;
      readonly isReadOnly: boolean;
      readonly specialised?: Scalar;
      readonly isSpecialization?: boolean;
    },
    scope: Scope
  ): { type: string; declarators: GlobalDeclarator[] } {
    const declarators: GlobalDeclarator[] = [];
    let type: string | undefined;
    for (;;) {
      const name = this.tokens.identifier();
      if (scope.declaresHere(name.text)) this.tokens.fail(`'${name.text}' : redefinition`, name.position);
      const declared = this.declared(base, typeSizes);
      type = this.sameElementType(type, declared, name);
      const size = declared.arraySize;
      const value = this.tokens.accept('=') ? this.initialiser(declared) : undefined;
      const arraySize = size === RUNTIME_SIZED && value ? arraySizeOf(value) || undefined : size;
      const values =
        specialised === undefined
          ? isConst && value
            ? constantLanes(value, this.constantLanes)
            : undefined
          : [specialised];
      scope.declare(name.text, {
        type,
        ...(arraySize !== undefined ? { arraySize } : {}),
        ...(declared.isSpecialisedSize ? { isSpecialisedSize: true } : {}),
        ...(isConst ? { isConst } : {}),
        ...(isReadOnly ? { isReadOnly } : {}),
        ...(isSpecialization ? { isSpecialization } : {}),
        ...(values ? { values } : {}),
      });
      declarators.push({
        name: name.text,
        position: name.position,
        ...(arraySize !== undefined ? { arraySize } : {}),
        ...(arraySize === RUNTIME_SIZED ? { isRuntimeSized: true } : {}),
        ...(value ? { value } : {}),
      });
      if (this.tokens.accept(';')) return { type, declarators };
      this.tokens.expect(',');
    }
  }

  /** Godot's linked text goes through one preprocessor, so the text reads the macros at the slot. */
  private sameElementType(shared: string | undefined, declared: SizedType, name: PpToken): string {
    if (shared !== undefined && shared !== declared.type)
      this.tokens.fail(
        `expected the element type ${shared} of the names before, found ${declared.type}`,
        name.position
      );
    return declared.type;
  }

  /** The value after `=`: an expression, or an initialiser list in braces (section 4.1.11). */
  private initialiser(declared: SizedType): Expression {
    if (this.tokens.peekText() === '{') return this.initialiserList(declared);
    const value = this.expressions.expression();
    if (declared.arraySize !== undefined) return value;
    return this.expressions.converted(value, declared.type);
  }

  /** `{ a, b }`: the constructor of an array, a struct, a vector or a matrix, in its parts. */
  private initialiserList(declared: SizedType): Expression {
    const position = this.tokens.expect('{').position;
    const parts = initialiserParts(declared, (type) => this.structs.get(type));
    const elements: Expression[] = [];
    while (!this.tokens.accept('}')) {
      const part = parts(elements.length);
      if (!part) this.tokens.fail(`too many initialisers for ${declared.type}`);
      elements.push(this.initialiser(part));
      if (this.tokens.peekText() !== '}') this.tokens.expect(',');
    }
    return this.expressions.constructed(declared, elements, position);
  }

  private functionDeclaration(returns: SizedType, position: SourcePosition): TemplateDeclaration {
    if (returns.arraySize === RUNTIME_SIZED) this.tokens.fail('array size required', position);
    const rname = this.tokens.identifier().text;
    const args = this.parameterList();
    const signature = `${rname}(${args.map((arg) => `${arg.type}[${arg.arraySize ?? 0}]`).join(',')})`;
    const name = this.overloadNames.get(signature) ?? this.declaredOverload(rname, returns, args);
    this.overloadNames.set(signature, name);
    const header = {
      name,
      rname,
      returnType: returns.type,
      ...(returns.arraySize !== undefined ? { returnArraySize: returns.arraySize } : {}),
      arguments: args,
      position,
    };
    if (this.tokens.accept(';')) return { kind: 'prototype', function: header, position };
    const body = this.functionBody(args, returns);
    const definition: FunctionNode = { kind: 'function', ...header, body };
    return definition;
  }

  /** Adds a new overload of `rname`, named for its place among them. */
  private declaredOverload(rname: string, returns: SizedType, args: readonly Argument[]): string {
    const overloads = this.functions.get(rname) ?? [];
    const name = overloads.length === 0 ? rname : `${rname}@${overloads.length + 1}`;
    overloads.push({
      name,
      rname,
      returns,
      parameters: args.map(({ type, qualifier, arraySize }) => ({
        type,
        qualifier,
        ...(arraySize !== undefined ? { arraySize } : {}),
      })),
    });
    this.functions.set(rname, overloads);
    return name;
  }

  private parameterList(): Argument[] {
    this.tokens.expect('(');
    const args: Argument[] = [];
    if (this.tokens.accept(')')) return args;
    if (this.tokens.peekText() === 'void' && this.tokens.peekText(1) === ')') {
      this.tokens.next();
      this.tokens.next();
      return args;
    }
    for (;;) {
      const qualifiers = this.qualifiers();
      const base = this.typeName();
      const typeSizes = this.expressions.arraySizes();
      const nameToken = this.tokens.peek()?.kind === 'identifier' ? this.tokens.next() : undefined;
      const { type, arraySize, isSpecialisedSize } = this.declared(base, typeSizes);
      const qualifier: Qualifier =
        (['inout', 'out', 'in'] as const).find((word) => qualifiers.words.includes(word)) ?? 'in';
      const otherWords = qualifiers.words.filter((word) => !['in', 'out', 'inout', 'const'].includes(word));
      args.push({
        name: nameToken?.text ?? '',
        type,
        qualifier,
        position: nameToken?.position ?? this.tokens.position(),
        ...(qualifiers.words.includes('const') ? { isConst: true } : {}),
        ...(arraySize !== undefined ? { arraySize } : {}),
        ...(isSpecialisedSize ? { isSpecialisedSize } : {}),
        ...(otherWords.length > 0 ? { words: otherWords } : {}),
      });
      if (this.tokens.accept(')')) return args;
      this.tokens.expect(',');
    }
  }

  private functionBody(args: readonly Argument[], returns: SizedType): BlockNode {
    const outer = this.scope;
    this.scope = this.globals.child();
    this.returns = returns;
    for (const argument of args)
      if (argument.name)
        this.scope.declare(argument.name, {
          type: argument.type,
          ...(argument.arraySize !== undefined ? { arraySize: argument.arraySize } : {}),
          ...(argument.isSpecialisedSize ? { isSpecialisedSize: true } : {}),
          ...(argument.isConst ? { isConst: true } : {}),
        });
    try {
      return this.block(this.tokens.expect('{').position);
    } finally {
      this.scope = outer;
    }
  }

  /** The statements after a `{`, up to its `}`, in a scope of their own, each read by `read`. */
  private block(position: SourcePosition, read: () => Statement = () => this.statement()): BlockNode {
    return this.within(() => {
      const statements: Statement[] = [];
      while (!this.tokens.accept('}')) statements.push(read());
      return { kind: 'block', statements, position };
    });
  }

  /** Each `global` uniform's member, which holds its first slot of the buffer (`shader_compiler.cpp:589`). */
  private declareGlobalIndices(): void {
    for (const name of this.material!.globalIndices) this.globals.declare(name, { type: 'uint' });
  }

  /** The material's varyings this stage declares, each one in the scope of the stage. */
  private linkedVaryings(): GlobalNode[] {
    const stage = this.stage === 'vertex' || this.stage === 'fragment' ? this.stage : undefined;
    const varyings = stage ? this.material!.varyings[stage] : [];
    for (const varying of varyings)
      for (const { name, arraySize } of varying.declarators)
        this.globals.declare(name, { type: varying.type, ...(arraySize ? { arraySize } : {}) });
    return [...varyings];
  }

  /** A section the material does not fill is empty, as Godot's text is. */
  private linkedCode(body: BlockNode | undefined, position: SourcePosition, macros: SlotMacros): BlockNode {
    if (!body) return { kind: 'block', statements: [], position };
    return this.linkedBlock(body, macros);
  }

  /** A struct of the material as it is, or a function with each built-in read as its GLSL text. */
  private linkedGlobal(global: StructNode | FunctionNode, macros: SlotMacros): StructNode | FunctionNode {
    return global.kind === 'function' ? { ...global, body: this.linkedBlock(global.body, macros) } : global;
  }

  private linkedBlock(block: BlockNode, macros: SlotMacros): BlockNode {
    // GLES3 pairs RADIANCE with no sampler and reads it as its cube (`shader_compiler.cpp:1338`).
    const isOctmapRadiance = this.material!.customSamplers['RADIANCE'] !== undefined;
    const radianceRead = withExpressionsMapped(block, (expression) =>
      isOctmapRadiance && isRadianceCall(expression) ? this.radianceText(expression, macros) : expression
    );
    return withExpressionsMapped(radianceRead, (expression) => {
      if (expression.kind === 'variable' && expression.builtIn) return this.builtInText(expression, macros);
      const bufferText =
        expression.kind === 'variable' && this.material!.bufferUniformTexts.get(expression.name);
      if (bufferText) return this.bufferUniformRead(expression as VariableNode, bufferText, macros);
      return isCall(expression) && expression.row.family === 'stage function'
        ? this.stageFunctionCall(expression)
        : expression;
    });
  }

  /** A stage function is the template's own function its rename names (`shader_compiler.cpp:1046`). */
  private stageFunctionCall(call: CallNode): CallNode {
    const name = this.material!.renames[call.rname];
    if (name === undefined || this.functionsNamed(name).length === 0)
      this.tokens.fail(`'${call.rname}' names no function of the template`, call.position);
    return { ...call, row: namedRow('OP_CALL'), function: name, rname: name };
  }

  private radianceText(call: CallNode, macros: SlotMacros): Expression {
    const material = this.material!;
    const read = { texture: material.renames['RADIANCE']!, sampler: material.customSamplers['RADIANCE']! };
    return radianceCall(call, read, (text, operands) => {
      const scope: TemplateScope = {
        variable: (name) => {
          const operand = operands.get(name);
          return operand ? { type: operand.type, isReadOnly: true } : this.variable(name);
        },
        members: (type) => this.members(type),
        functionsNamed: (name) => this.functionsNamed(name),
      };
      const tokens = this.textTokens(text, call.position, macros);
      const expression = new GlslExpressionParser(tokens, scope, this.indexCheck).expression();
      if (!tokens.isAtEnd()) tokens.fail('expected the end of the text of the RADIANCE read');
      if (expression.type !== call.type)
        tokens.fail(
          `the RADIANCE read gives ${expression.type} in the template, not ${call.type}`,
          call.position
        );
      return expression;
    });
  }

  /** `text` as tokens at `position`, through the one preprocessor that reads the macros at the slot. */
  private textTokens(text: string, position: SourcePosition, macros: SlotMacros): TemplateCursor {
    const line = { text, file: position.file, line: position.line };
    return new TemplateCursor(preprocess([line], macros).tokens.map((token) => ({ ...token, position })));
  }

  /** A uniform the global buffer holds, read as Godot's text for it (`shader_compiler.cpp:947-954`). */
  private bufferUniformRead(variable: VariableNode, text: string, macros: SlotMacros): Expression {
    const tokens = this.textTokens(text, variable.position, macros);
    const expression = new GlslExpressionParser(tokens, this, this.indexCheck).expression();
    if (!tokens.isAtEnd()) tokens.fail(`expected the end of the text of '${variable.name}'`);
    return expression;
  }

  private builtInText(variable: VariableNode, macros: SlotMacros): Expression {
    const rename = this.material!.renames[variable.name];
    if (rename === undefined)
      this.tokens.fail(`'${variable.name}' has no GLSL text in the mode table`, variable.position);
    // A texture built-in pairs with its sampler, as in Vulkan GLSL (`shader_compiler.cpp:1275-1336`).
    const sampler = this.material!.customSamplers[variable.name];
    const text = sampler ? `${variable.type}(${rename}, ${sampler})` : rename;
    const tokens = this.textTokens(text, variable.position, macros);
    const parser = new GlslExpressionParser(tokens, this, this.indexCheck);
    const expression = parser.expression();
    if (!tokens.isAtEnd()) tokens.fail(`expected the end of the text of '${variable.name}'`);
    // Godot pastes the text, so GLSL converts it as it converts any value: `int` to `uint` (4.1.10).
    if (expression.type !== variable.type && !convertsImplicitly(expression.type, variable.type))
      tokens.fail(
        `'${variable.name}' reads ${expression.type} in the template, not ${variable.type}`,
        variable.position
      );
    return parser.converted(expression, variable.type);
  }

  private within<T>(read: () => T): T {
    const outer = this.scope;
    this.scope = outer.child();
    try {
      return read();
    } finally {
      this.scope = outer;
    }
  }

  /** One statement as its own block, the body of a branch or a loop. */
  private body(): BlockNode {
    const position = this.tokens.position();
    if (this.tokens.accept('{')) return this.block(position);
    return this.within(() => ({ kind: 'block', statements: [this.statement()], position }));
  }

  private statement(): Statement {
    if (this.statementNesting >= MAX_STATEMENT_DEPTH) this.tokens.fail(STATEMENT_DEPTH_REFUSAL);
    this.statementNesting += 1;
    try {
      return this.statementOfKind();
    } finally {
      this.statementNesting -= 1;
    }
  }

  private statementOfKind(): Statement {
    const token = this.tokens.current();
    if (token.kind === 'slot') {
      this.tokens.next();
      if (!this.material) return { kind: 'slot', name: token.slot!.name, position: token.position };
      return this.linkedCode(this.material.code.get(token.slot!.name), token.position, token.macros);
    }
    const attributes = this.attributes();
    const position = this.tokens.position();
    switch (this.tokens.peek()?.kind === 'identifier' ? this.tokens.peekText() : '') {
      case 'if':
        return this.ifStatement(position, attributes);
      case 'for':
        return this.forStatement(position, attributes);
      case 'while':
        return this.whileStatement(position, attributes);
      case 'do':
        return this.doStatement(position, attributes);
      case 'switch':
        return this.switchStatement(position, attributes);
      case 'case':
      case 'default':
        return this.tokens.fail(
          `expected a statement, found a '${this.tokens.peekText()}' label outside a switch`
        );
      case 'break':
      case 'continue':
      case 'discard':
        return this.simpleFlow(position);
      case 'return':
        return this.returnStatement(position);
    }
    if (this.tokens.accept('{')) return this.block(position);
    if (this.tokens.accept(';')) return emptyStatement(position);
    if (this.startsDeclaration()) return this.localDeclaration(position);
    const expression = this.expressions.expression();
    this.tokens.expect(';');
    return expression;
  }

  /** `[[dont_unroll]]` and the other attributes of `GL_EXT_control_flow_attributes`. */
  private attributes(): string[] {
    const attributes: string[] = [];
    while (this.tokens.peekText() === '[' && this.tokens.peekText(1) === '[') {
      this.tokens.next();
      this.tokens.next();
      for (;;) {
        attributes.push(this.tokens.identifier().text);
        if (!this.tokens.accept(',')) break;
      }
      this.tokens.expect(']');
      this.tokens.expect(']');
    }
    return attributes;
  }

  /** A declaration starts with `const`, a precision, or a type and then a name, maybe after `[n]`. */
  private startsDeclaration(): boolean {
    const text = this.tokens.peekText();
    if (text === 'const' || PRECISIONS.has(text)) return true;
    if (!this.isTypeStart()) return false;
    let offset = 1;
    while (this.tokens.peekText(offset) === '[') {
      // eslint-disable-next-line work/nested-loop-spends-work -- `offset` only grows, so both loops walk the tokens once.
      while (this.tokens.peek(offset) && this.tokens.peekText(offset) !== ']') offset += 1;
      offset += 1;
    }
    return this.tokens.peek(offset)?.kind === 'identifier';
  }

  private localDeclaration(position: SourcePosition): DeclarationNode {
    const isConst = this.tokens.accept('const');
    const words: string[] = [];
    while (PRECISIONS.has(this.tokens.peekText())) words.push(this.tokens.next().text);
    const base = this.typeName();
    const { type, declarators } = this.declarators(
      base,
      this.expressions.arraySizes(),
      { isConst, isReadOnly: false },
      this.scope
    );
    return {
      kind: 'declaration',
      type,
      isConst,
      declarators,
      position,
      ...(words.length > 0 ? { words } : {}),
    };
  }

  private condition(): Expression {
    this.tokens.expect('(');
    const condition = this.expressions.expression();
    this.tokens.expect(')');
    return condition;
  }

  private ifStatement(position: SourcePosition, attributes: readonly string[]): ControlFlowNode {
    this.tokens.next();
    const condition = this.condition();
    const blocks = [this.body()];
    if (this.tokens.accept('else')) blocks.push(this.body());
    return flow('FLOW_OP_IF', [condition], blocks, position, attributes);
  }

  private forStatement(position: SourcePosition, attributes: readonly string[]): ControlFlowNode {
    this.tokens.next();
    this.tokens.expect('(');
    return this.within(() => {
      const initPosition = this.tokens.position();
      const init: BlockNode = {
        kind: 'block',
        statements: this.tokens.accept(';') ? [] : [this.forInit()],
        position: initPosition,
      };
      const conditions = this.expressionsUntil(';');
      const steps = this.expressionsUntil(')');
      const body = this.body();
      return flow('FLOW_OP_FOR', [], [init, conditions, steps, body], position, attributes);
    });
  }

  private forInit(): Statement {
    if (this.startsDeclaration()) return this.localDeclaration(this.tokens.position());
    const expression = this.expressions.expression();
    this.tokens.expect(';');
    return expression;
  }

  /** The `,`-separated expressions of a `for` part, up to `end`, as a block of them. */
  private expressionsUntil(end: string): BlockNode {
    const position = this.tokens.position();
    const statements: Expression[] = [];
    while (!this.tokens.accept(end)) {
      statements.push(this.expressions.expression());
      if (this.tokens.peekText() !== end) this.tokens.expect(',');
    }
    return { kind: 'block', statements, position };
  }

  private whileStatement(position: SourcePosition, attributes: readonly string[]): ControlFlowNode {
    this.tokens.next();
    const condition = this.condition();
    return flow('FLOW_OP_WHILE', [condition], [this.body()], position, attributes);
  }

  private doStatement(position: SourcePosition, attributes: readonly string[]): ControlFlowNode {
    this.tokens.next();
    const body = this.body();
    this.tokens.expect('while');
    const condition = this.condition();
    this.tokens.expect(';');
    return flow('FLOW_OP_DO', [condition], [body], position, attributes);
  }

  /** `switch (v) { ... }`: a block of its labels, the tree `parseBlock.ts` builds for Godot's own text. */
  private switchStatement(position: SourcePosition, attributes: readonly string[]): ControlFlowNode {
    this.tokens.next();
    const value = this.condition();
    if (!SWITCH_TYPES.has(canonicalType(value.type)))
      this.tokens.fail(`expected an int or uint switch value, found ${value.type}`, value.position);
    const blockPosition = this.tokens.expect('{').position;
    const block = this.block(blockPosition, () => this.label(value.type));
    this.refuseRepeatedLabels(block);
    return flow('FLOW_OP_SWITCH', [value], [block], position, attributes);
  }

  /** `case n:` or `default:` up to the next label; the labels share the switch's scope (GLSL 4.60, 6.2). */
  private label(selectorType: string): ControlFlowNode {
    const position = this.tokens.position();
    const word = this.tokens.peekText();
    if (!LABEL_WORDS.has(word)) this.tokens.fail(`expected 'case' or 'default' in a switch, found '${word}'`);
    this.tokens.next();
    const isCase = word === 'case';
    const expressions = isCase ? [this.caseValue(selectorType)] : [];
    this.tokens.expect(':');
    const statements: Statement[] = [];
    while (!LABEL_ENDS.has(this.tokens.peekText())) statements.push(this.statement());
    if (statements.length === 0 && this.tokens.peekText() === '}')
      this.tokens.fail(`expected a statement after the last label '${word}', found '}'`);
    const body: BlockNode = { kind: 'block', statements, position };
    return flow(isCase ? 'FLOW_OP_CASE' : 'FLOW_OP_DEFAULT', expressions, [body], position, []);
  }

  /** A constant of the selector's type, as `case 0:` converts in a `uint` switch (GLSL 4.60, 6.2). */
  private caseValue(selectorType: string): ConstantNode {
    const written = this.expressions.constantInteger();
    const value = constantScalar(this.expressions.converted(written, selectorType), this.constantLanes);
    if (value === undefined)
      this.tokens.fail('case label must be a constant integer expression', written.position);
    return { kind: 'constant', type: selectorType, values: [value], position: written.position };
  }

  /** Each case value once, and one `default` at most (GLSL 4.60, 6.2). */
  private refuseRepeatedLabels(labels: BlockNode): void {
    const seen = new Set<string>();
    for (const label of labels.statements as ControlFlowNode[]) {
      const head =
        label.flow === 'FLOW_OP_CASE'
          ? `case ${String((label.expressions[0] as ConstantNode).values[0])}`
          : 'default';
      if (seen.has(head))
        this.tokens.fail(`expected one '${head}' in a switch, found a second`, label.position);
      seen.add(head);
    }
  }

  private simpleFlow(position: SourcePosition): ControlFlowNode {
    const word = this.tokens.next().text;
    this.tokens.expect(';');
    const flows: Readonly<Record<string, Flow>> = {
      break: 'FLOW_OP_BREAK',
      continue: 'FLOW_OP_CONTINUE',
      discard: 'FLOW_OP_DISCARD',
    };
    return flow(flows[word]!, [], [], position, []);
  }

  private returnStatement(position: SourcePosition): ControlFlowNode {
    this.tokens.next();
    if (this.tokens.accept(';')) return flow('FLOW_OP_RETURN', [], [], position, []);
    const value = this.expressions.expression();
    this.tokens.expect(';');
    const returned =
      this.returns.arraySize === undefined ? this.expressions.converted(value, this.returns.type) : value;
    return flow('FLOW_OP_RETURN', [returned], [], position, []);
  }
}

const emptyStatement = (position: SourcePosition): Expression => ({
  kind: 'operator',
  type: 'void',
  op: 'OP_EMPTY',
  row: namedRow('OP_EMPTY'),
  operands: [],
  position,
});

function flow(
  name: Flow,
  expressions: readonly Expression[],
  blocks: readonly BlockNode[],
  position: SourcePosition,
  attributes: readonly string[]
): ControlFlowNode {
  return {
    kind: 'control flow',
    flow: name,
    expressions,
    blocks,
    position,
    ...(attributes.length > 0 ? { attributes } : {}),
  };
}

/** The type of each part of an initialiser list of `declared`, by its index: nothing past the last. */
function initialiserParts(
  declared: SizedType,
  members: (type: string) => readonly StructMember[] | undefined
): (index: number) => SizedType | undefined {
  const { type, arraySize } = declared;
  if (arraySize !== undefined) {
    const element = elementOf(type);
    return (index) => (index < arraySize ? element : undefined);
  }
  const fields = members(type);
  if (fields) return (index) => fields[index];
  return (index) => initialiserPart(type, index);
}

/** A stage input, a uniform or a `readonly` buffer. */
function isReadOnlyStorage(qualifiers: GlobalQualifiers): boolean {
  return qualifiers.words.some((word) => word === 'in' || word === 'uniform' || word === 'readonly');
}

/** The lanes of a constant value: a literal's, or a folded scalar's. */
function constantLanes(
  value: Expression,
  lookup: (name: string) => readonly Scalar[] | undefined
): readonly Scalar[] | undefined {
  if (value.kind === 'constant') return value.values;
  const scalar = constantScalar(value, lookup);
  return scalar === undefined ? undefined : [scalar];
}
