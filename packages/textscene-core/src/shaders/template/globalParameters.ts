import type {
  Argument,
  BlockNode,
  CallNode,
  Expression,
  FunctionNode,
  StructMember,
} from '../language/shaderTree.js';
import { isCall, mapScoped, someIn } from '../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from './templateTree.js';

/** The storage words of a global whose value a stage function cannot write, or the next stage gives. */
const READ_ONLY_WORDS = new Set(['uniform', 'buffer', 'const', 'in', 'shared']);

/** A `const` array a computed index may read, so `main` holds it in a variable: `num_taps`. */
const isConstantArray = (global: GlobalNode) =>
  global.qualifiers.words.includes('const') && global.declarators.some(({ arraySize }) => arraySize);

/** A TSL function reads only its parameters, so each global `main` holds and it touches is `inout`. */
export function withGlobalParameters(
  stage: TemplateStageNode,
  result: StructMember,
  written: readonly StructMember[] = []
): TemplateStageNode {
  const writable = writableGlobals(stage, [result, ...written]);
  const reads = new Map<string, FunctionReads>();
  for (const part of stage.declarations)
    if (part.kind === 'function') reads.set(part.name, readsOf(part, writable));
  const parameters = touchedGlobals(reads, writable);
  const passed = (name: string) => (name === 'main' ? NONE : (parameters.get(name) ?? NONE));
  const declaration = (part: TemplateDeclaration): TemplateDeclaration => {
    if (part.kind === 'prototype')
      return { ...part, function: withParameters(part.function, passed(part.function.name), writable) };
    if (part.kind !== 'function') return part;
    const passesGlobals = someIn(reads.get(part.name)!.callees, (name) => passed(name).length > 0);
    const body = passesGlobals ? withPassedGlobals(part, passed, writable) : part.body;
    const names = passed(part.name);
    if (names.length === 0 && body === part.body) return part;
    return { ...withParameters(part, names, writable), body };
  };
  return { ...stage, declarations: stage.declarations.map(declaration) };
}

/** The results and each global `main` holds in a variable: no storage, `out`, or a `const` array. */
function writableGlobals(
  stage: TemplateStageNode,
  results: readonly StructMember[]
): ReadonlyMap<string, StructMember> {
  const globals = new Map<string, StructMember>(results.map((result) => [result.name, result]));
  const isWritable = (global: GlobalNode) =>
    !global.qualifiers.words.some((word) => READ_ONLY_WORDS.has(word)) || isConstantArray(global);
  for (const declaration of stage.declarations)
    if (declaration.kind === 'global' && isWritable(declaration))
      for (const { name, arraySize } of declaration.declarators)
        globals.set(name, { name, type: declaration.type, ...(arraySize ? { arraySize } : {}) });
  return globals;
}

const NONE: readonly string[] = [];

interface FunctionReads {
  readonly globals: ReadonlySet<string>;
  readonly callees: ReadonlySet<string>;
}

/** The writable globals of each function, its own and its callees', in the order of `writable`. */
function touchedGlobals(
  reads: ReadonlyMap<string, FunctionReads>,
  writable: ReadonlyMap<string, StructMember>
): ReadonlyMap<string, readonly string[]> {
  const touched = new Map<string, readonly string[]>();
  const visiting = new Set<string>();
  const visit = (name: string): readonly string[] => {
    const known = touched.get(name);
    if (known) return known;
    const own = reads.get(name);
    if (!own || visiting.has(name)) return NONE;
    visiting.add(name);
    const names = new Set(own.globals);
    for (const callee of own.callees) for (const global of visit(callee)) names.add(global);
    visiting.delete(name);
    const ordered: string[] = [];
    if (names.size) for (const global of writable.keys()) if (names.has(global)) ordered.push(global);
    touched.set(name, ordered);
    return ordered;
  };
  for (const name of reads.keys()) visit(name);
  return touched;
}

/** Find calls while checking which variables are hidden. The unchanged expressions keep their identity. */
function readsOf(definition: FunctionNode, writable: ReadonlyMap<string, StructMember>): FunctionReads {
  const globals = new Set<string>();
  const callees = new Set<string>();
  const parameters = new Set(definition.arguments.map((argument) => argument.name));
  mapScoped(definition.body, parameters, (expression, hidden) => {
    if (isCall(expression)) callees.add(expression.function);
    if (expression.kind === 'variable' && writable.has(expression.name) && !hidden.has(expression.name))
      globals.add(expression.name);
    return expression;
  });
  return { globals, callees };
}

/** `signature` with an `inout` parameter for each of `names`. */
function withParameters<Signature extends Omit<FunctionNode, 'body' | 'kind'>>(
  signature: Signature,
  names: readonly string[],
  writable: ReadonlyMap<string, StructMember>
): Signature {
  if (names.length === 0) return signature;
  const own = new Set(signature.arguments.map((argument) => argument.name));
  const added = names.map((name): Argument => {
    if (own.has(name))
      throw new Error(`expected no parameter of ${signature.rname} named as the global ${name} it touches`);
    const { type, arraySize } = writable.get(name)!;
    return {
      name,
      type,
      qualifier: 'inout',
      ...(arraySize ? { arraySize } : {}),
      position: signature.position,
    };
  });
  return { ...signature, arguments: [...signature.arguments, ...added] };
}

/** `definition`'s body with each call of a function that touches globals passing them by name. */
function withPassedGlobals(
  definition: FunctionNode,
  passed: (name: string) => readonly string[],
  writable: ReadonlyMap<string, StructMember>
): BlockNode {
  const passes = (expression: Expression): expression is CallNode =>
    isCall(expression) && passed(expression.function).length > 0;
  const parameters = new Set(definition.arguments.map((argument) => argument.name));
  return mapScoped(definition.body, parameters, (expression, hidden) =>
    passes(expression)
      ? withGlobalOperands(expression, passed(expression.function), writable, hidden)
      : expression
  );
}

function withGlobalOperands(
  call: CallNode,
  names: readonly string[],
  writable: ReadonlyMap<string, StructMember>,
  hidden: ReadonlySet<string>
): CallNode {
  const operands = names.map((name): Expression => {
    if (hidden.has(name))
      throw new Error(`expected no local named ${name} where ${call.rname} needs the global ${name}`);
    const { type, arraySize } = writable.get(name)!;
    return { kind: 'variable', name, type, ...(arraySize ? { arraySize } : {}), position: call.position };
  });
  return {
    ...call,
    operands: [...call.operands, ...operands],
    qualifiers: [...call.qualifiers, ...names.map(() => 'inout' as const)],
  };
}
