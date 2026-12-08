import { dirname, join, normalize } from 'node:path';
import { SourceCode } from 'eslint';
import { parseForESLint } from '@typescript-eslint/parser';
import {
  FRAME_HOOK_SITES,
  findVariable,
  isFunction,
  isColdTagged,
  isTagged,
  mayHoldRoots,
  perFrameFunctions,
  rootCollector,
  variablesReadBy,
} from './frameGarbage.mjs';

const HOOK_SITE_TYPES = new Set(FRAME_HOOK_SITES.split(', '));
const SOURCE_SUFFIXES = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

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

/** Reads modules by path through `read`, which returns the text or null, and parses each once. */
function moduleStore(read) {
  const texts = new Map();
  const modules = new Map();
  const text = (path) => {
    if (!texts.has(path)) texts.set(path, read(path));
    return texts.get(path);
  };
  const get = (path) => {
    if (!modules.has(path)) modules.set(path, text(path) === null ? null : parseModule(path, text(path)));
    return modules.get(path);
  };
  return { text, get, has: (path) => text(path) !== null };
}

/** The function `module` exports as `name`, following re-exports, or null. */
function exportedFunction(store, module, name) {
  for (const statement of module.sourceCode.ast.body) {
    if (statement.type === 'ExportAllDeclaration') {
      const found = importedFunction(store, module, statement.source.value, name);
      if (found) return found;
    }
    if (statement.type !== 'ExportNamedDeclaration' || statement.declaration) continue;
    const specifier = statement.specifiers.find((each) => each.exported.name === name);
    if (!specifier) continue;
    if (statement.source)
      return importedFunction(store, module, statement.source.value, specifier.local.name);
    return ownFunction(store, module, specifier.local.name);
  }
  return ownFunction(store, module, name);
}

function ownFunction(store, module, name) {
  const variable = module.sourceCode.scopeManager.globalScope.childScopes[0]?.set.get(name);
  return variable ? functionBehind(store, module, variable) : null;
}

function importedFunction(store, module, specifier, name) {
  const path = resolveImport(module.path, specifier, store.has);
  return path ? exportedFunction(store, store.get(path), name) : null;
}

/** The function a module-level name holds, in this module or through its import, with its module. */
function functionBehind(store, module, variable) {
  const def = variable.defs[0];
  if (def?.type === 'ImportBinding' && def.node.type === 'ImportSpecifier') {
    return importedFunction(store, module, def.parent.source.value, def.node.imported.name);
  }
  const fn = def?.type === 'FunctionName' ? def.node : isFunction(def?.node.init) ? def.node.init : null;
  return fn ? { module, fn } : null;
}

const lineOf = ({ module, fn }) => `${module.path}:${fn.loc.start.line}`;

/**
 * Each function of another module that a per-frame function calls or hands on, and that carries no
 * `@perFrame` tag, so the rule would not check it.
 */
export function untaggedCallees(paths, read) {
  const store = moduleStore(read);
  const untagged = new Map();
  for (const path of paths) {
    const text = store.text(path);
    if (text === null || !mayHoldRoots(text)) continue;
    const module = store.get(path);
    if (module.roots.length === 0) continue;
    const { sourceCode } = module;
    const imported = [];
    module.roots.forEach((root) => {
      if (root.type === 'Identifier') imported.push(findVariable(sourceCode, root));
    });
    perFrameFunctions(sourceCode, module.roots).forEach((fn) => {
      imported.push(...variablesReadBy(fn, sourceCode.scopeManager));
    });
    for (const variable of imported) {
      if (variable?.defs[0]?.type !== 'ImportBinding') continue;
      const callee = functionBehind(store, module, variable);
      if (!callee || isTagged(callee.fn, callee.module.sourceCode)) continue;
      if (isColdTagged(callee.fn, callee.module.sourceCode)) continue;
      untagged.set(lineOf(callee), `${lineOf(callee)} ${variable.name}, called each frame from ${path}`);
    }
  }
  return [...untagged.values()].sort();
}
