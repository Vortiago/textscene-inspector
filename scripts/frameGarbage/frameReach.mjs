import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { SourceCode } from 'eslint';
import { parseForESLint } from '@typescript-eslint/parser';
import { isFunction } from '../eslintAst.mjs';
import {
  FRAME_HOOK_SITES,
  findVariable,
  isColdTagged,
  isTagged,
  mayHoldRoots,
  perFrameFunctions,
  rootCollector,
  variablesReadBy,
} from './frameGarbage.mjs';

const HOOK_SITE_TYPES = new Set(FRAME_HOOK_SITES.split(', '));
const SOURCE_SUFFIXES = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

/** A summary holds what the rules decide, so a change to any of these files makes every summary stale. */
const SUMMARY_VERSION = createHash('sha256')
  .update(readFileSync(new URL('../eslintAst.mjs', import.meta.url)))
  .update(readFileSync(new URL('./frameGarbage.mjs', import.meta.url)))
  .update(readFileSync(new URL(import.meta.url)))
  .digest('hex');

/** One module, parsed once, with the per-frame roots its own tags and hooks give. */
function parseModule(path, text) {
  const { ast, scopeManager, visitorKeys } = parseForESLint(text, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    range: true,
    loc: true,
    comment: true,
    tokens: true,
    jsx: path.endsWith('x'),
    filePath: path,
  });
  const sourceCode = new SourceCode({ text, ast, scopeManager, visitorKeys });
  const collector = rootCollector(sourceCode);
  const walk = (node, parent) => {
    node.parent = parent;
    if (isFunction(node)) collector.visitFunction(node);
    if (HOOK_SITE_TYPES.has(node.type)) collector.visitHookSite(node);
    for (const key of visitorKeys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach((item) => item?.type && walk(item, node));
      else if (child?.type) walk(child, node);
    }
  };
  walk(ast, null);
  return { path, sourceCode, roots: collector.roots };
}

/** The path a relative import names, among the paths `has` knows, or null for a package import. */
function resolveImport(fromPath, specifier, has) {
  if (!specifier.startsWith('.')) return null;
  const base = normalize(join(dirname(fromPath), specifier)).replace(/\.js$/, '');
  return SOURCE_SUFFIXES.map((suffix) => base + suffix).find(has) ?? null;
}

/** A module's per-frame imports, module-level names and export statements, from one parse. */
function summarise(path, text) {
  const { sourceCode, roots } = parseModule(path, text);
  return {
    reads: importsReadEachFrame(sourceCode, roots),
    names: moduleNames(sourceCode),
    exports: exportSteps(sourceCode),
  };
}

function importsReadEachFrame(sourceCode, roots) {
  if (roots.length === 0) return [];
  const variables = [];
  roots.forEach((root) => {
    if (root.type === 'Identifier') variables.push(findVariable(sourceCode, root));
  });
  perFrameFunctions(sourceCode, roots).forEach((fn) => {
    variables.push(...variablesReadBy(fn, sourceCode.scopeManager));
  });
  const reads = new Map();
  for (const variable of variables) {
    const binding = importBinding(variable);
    if (binding) reads.set(variable.name, { local: variable.name, ...binding });
  }
  return [...reads.values()];
}

/** The module and name a named import binds, or null for any other variable. */
function importBinding(variable) {
  const def = variable?.defs[0];
  if (def?.type !== 'ImportBinding' || def.node.type !== 'ImportSpecifier') return null;
  return { source: def.parent.source.value, name: def.node.imported.name };
}

/** Each module-level name that holds a function or a named import. */
function moduleNames(sourceCode) {
  const names = {};
  const scope = sourceCode.scopeManager.globalScope.childScopes[0];
  for (const [name, variable] of scope?.set ?? []) {
    const binding = importBinding(variable);
    if (binding) names[name] = { import: binding };
    const def = variable.defs[0];
    const fn = def?.type === 'FunctionName' ? def.node : isFunction(def?.node.init) ? def.node.init : null;
    if (fn)
      names[name] = {
        fn: {
          line: fn.loc.start.line,
          isTagged: isTagged(fn, sourceCode),
          isCold: isColdTagged(fn, sourceCode),
        },
      };
  }
  return names;
}

/** The module's `export * from` and `export { … }` statements, in order. */
function exportSteps(sourceCode) {
  const steps = [];
  for (const statement of sourceCode.ast.body) {
    if (statement.type === 'ExportAllDeclaration') steps.push({ all: statement.source.value });
    if (statement.type !== 'ExportNamedDeclaration' || statement.declaration) continue;
    const source = statement.source?.value ?? null;
    steps.push({
      source,
      specifiers: statement.specifiers.map((each) => [each.exported.name, each.local.name]),
    });
  }
  return steps;
}

/** Reads modules through `read`; `summaries` maps a path to its text's hash and summary, and grows. */
function moduleStore(read, summaries) {
  const texts = new Map();
  const text = (path) => {
    if (!texts.has(path)) texts.set(path, read(path));
    return texts.get(path);
  };
  const summary = (path) => {
    const hash = createHash('sha1').update(text(path)).digest('hex');
    const held = summaries.get(path);
    if (held?.hash === hash) return held.summary;
    const built = summarise(path, text(path));
    summaries.set(path, { hash, summary: built });
    return built;
  };
  return { text, summary, has: (path) => text(path) !== null };
}

/** The function `path` exports as `name`, following re-exports, or null. */
function exportedFunction(store, path, name) {
  for (const step of store.summary(path).exports) {
    if (step.all) {
      const found = importedFunction(store, path, step.all, name);
      if (found) return found;
      continue;
    }
    const specifier = step.specifiers.find(([exported]) => exported === name);
    if (!specifier) continue;
    if (step.source) return importedFunction(store, path, step.source, specifier[1]);
    return ownFunction(store, path, specifier[1]);
  }
  return ownFunction(store, path, name);
}

function ownFunction(store, path, name) {
  const held = store.summary(path).names[name];
  if (held?.import) return importedFunction(store, path, held.import.source, held.import.name);
  return held?.fn ? { path, ...held.fn } : null;
}

function importedFunction(store, path, specifier, name) {
  const target = resolveImport(path, specifier, store.has);
  return target ? exportedFunction(store, target, name) : null;
}

/** Callees in another module with no `@perFrame` tag, so the rule would not check them. */
export function untaggedCallees(paths, read, summaries = new Map()) {
  const store = moduleStore(read, summaries);
  const untagged = new Map();
  for (const path of paths) {
    const text = store.text(path);
    if (text === null || !mayHoldRoots(text)) continue;
    for (const { local, source, name } of store.summary(path).reads) {
      const callee = importedFunction(store, path, source, name);
      if (!callee || callee.isTagged || callee.isCold) continue;
      const at = `${callee.path}:${callee.line}`;
      untagged.set(at, `${at} ${local}, called each frame from ${path}`);
    }
  }
  return [...untagged.values()].sort();
}

/** The summaries `file` holds, or none when it is missing or the rules have changed since. */
export function loadSummaries(file) {
  try {
    const { version, entries } = JSON.parse(readFileSync(file, 'utf8'));
    if (version === SUMMARY_VERSION) return new Map(entries);
  } catch {
    // No cache yet: the walk summarises every module.
  }
  return new Map();
}

export function saveSummaries(file, summaries) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ version: SUMMARY_VERSION, entries: [...summaries] }));
}
