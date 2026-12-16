import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';

/** Below this many tokens, two functions match by chance: `return list[0]` is everywhere. */
const MIN_SHAPE_TOKENS = 24;

/** A contextual keyword such as `out` or `of` can be a variable name. */
const isName = (kind) =>
  kind === ts.SyntaxKind.Identifier ||
  (ts.tokenIsIdentifierOrKeyword(kind) && kind > ts.SyntaxKind.LastReservedWord);

/** The tokens of `text` with each identifier renamed by the order it first appears. */
function shapeOf(text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const renamed = new Map();
  const tokens = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    const token = scanner.getTokenText();
    if (!isName(kind)) {
      tokens.push(token);
      continue;
    }
    if (!renamed.has(token)) renamed.set(token, `$${renamed.size}`);
    tokens.push(renamed.get(token));
  }
  return tokens.length >= MIN_SHAPE_TOKENS ? tokens.join(' ') : undefined;
}

function namedFunction(node) {
  if (ts.isFunctionDeclaration(node) && node.name && node.body) return [node.name.text, node];
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) return undefined;
  const value = node.initializer;
  const isFunction = value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value));
  return isFunction ? [node.name.text, value] : undefined;
}

/** Each named function of a file, by name, as its parameters and body with identifiers renamed. */
export function functionShapes(path, text) {
  const shapes = new Map();
  const visit = (node) => {
    const found = namedFunction(node);
    if (found) {
      const [name, fn] = found;
      const parameters = text.slice(fn.parameters.pos, fn.parameters.end);
      const shape = shapeOf(`${parameters} ${fn.body.getText()}`);
      if (shape) shapes.set(name, shape);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFileOf(path, text));
  return shapes;
}
