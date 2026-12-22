import { parseForESLint } from '@typescript-eslint/parser';

function linkParents(node, visitorKeys) {
  for (const key of visitorKeys[node.type] ?? []) {
    for (const child of [node[key]].flat()) {
      if (!child) continue;
      child.parent = node;
      linkParents(child, visitorKeys);
    }
  }
}

function findAll(node, visitorKeys, predicate) {
  const children = (visitorKeys[node.type] ?? []).flatMap((key) => [node[key]].flat()).filter(Boolean);
  const below = children.flatMap((child) => findAll(child, visitorKeys, predicate));
  return predicate(node) ? [node, ...below] : below;
}

const sizeOf = ({ range }) => range[1] - range[0];

const contains = (outer, node) => outer.range[0] <= node.range[0] && outer.range[1] >= node.range[1];

// `<=` lets the module scope win over the global scope, which has the same block.
const scopeAt = (scopeManager, node) =>
  scopeManager.scopes
    .filter((scope) => contains(scope.block, node))
    .reduce((inner, scope) => (sizeOf(scope.block) <= sizeOf(inner.block) ? scope : inner));

/** The nodes and scopes of `code`, with each node linked to its parent as ESLint links them. */
export function parsedCode(code) {
  const { ast, scopeManager, visitorKeys } = parseForESLint(code, {
    range: true,
    loc: true,
    sourceType: 'module',
    ecmaVersion: 'latest',
  });
  linkParents(ast, visitorKeys);
  const find = (predicate) => {
    const [found] = findAll(ast, visitorKeys, predicate);
    if (!found) throw new Error(`expected a node that matches ${predicate} in: ${code}`);
    return found;
  };
  return { find, scopeAt: (node) => scopeAt(scopeManager, node) };
}
