import ts from 'typescript';
import { commentBlocks, sourceFileOf } from './commentBlocks.mjs';

const BACKTICKED_NAME = /`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`/g;
/** A word a reader takes for an identifier: `camelCase`, or `PascalCase` with a second capital. */
const BARE_NAME = /(?<![\w$`.'"-])(?:[a-z]+[A-Z][\w$]*|[A-Z][a-z\d]+[A-Z][\w$]*)(?![\w$`'"-])/g;
/** The rejected choice in "`X`, not `Y`: reason" names code that is gone on purpose. */
const REJECTED_NAME = /\bnot `([A-Za-z_$][\w$]*)/g;
/** The path of a JSDoc type names a file, and the type itself comes before or after it. */
const TYPE_PATH = /\bimport\((['"])[^'"]*\1\)|@import\b[^'"]*(['"])[^'"]*\2/g;
/** A path or a file name in a sentence, by its extension. With no folder before it, `h` is a height. */
const FILE_PATH =
  /[\w@./-]*\w\.(?:[cm]?[jt]sx?|json|ya?ml|md|html|css|gd|gdshader(?:inc)?|tscn|tres|cpp|(?<=\/[\w.-]*)h|glsl|py|png|svg|glb|gltf)\b(?!\()/g;
const WORD = /[A-Za-z_$][\w$]*/g;

/** Calls `visit` with `node` and with each node below it. */
function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

const isDeclaredName = (node) =>
  ts.isIdentifier(node) && ts.isDeclaration(node.parent) && node.parent.name === node;

const isImportedName = (node) => ts.isImportSpecifier(node.parent);

/** A `@param` of a function repeats a name of the code. The one of a `@callback` has no code. */
const isCallbackParameter = (node) =>
  ts.isJSDocParameterTag(node.parent) && node.parent.name === node && ts.isJSDocSignature(node.parent.parent);

/** The `frameCount` of `@param {number} options.frameCount`, and of the same `@property`. */
const isDottedField = (node) =>
  ts.isQualifiedName(node.parent) &&
  node.parent.right === node &&
  ts.isJSDocPropertyLikeTag(node.parent.parent);

const JSDOC_NAMES = [isDeclaredName, isImportedName, isCallbackParameter, isDottedField];

/** The names that JSDoc declares or imports. */
function jsDocNames(sourceFile) {
  const names = [];
  const visit = (node) => {
    if (ts.isIdentifier(node) && JSDOC_NAMES.some((isName) => isName(node))) names.push(node.text);
  };
  // The tree holds the blocks of a node apart from the code below it.
  walk(sourceFile, ({ jsDoc = [] }) => jsDoc.forEach((block) => walk(block, visit)));
  return names;
}

/** The names that the code or its JSDoc declares or imports, which a comment may name as this file's own. */
function declaredNames(sourceFile) {
  const names = new Set(jsDocNames(sourceFile));
  walk(sourceFile, (node) => isDeclaredName(node) && names.add(node.text));
  return names;
}

/** Every identifier of the code, every word of its strings and every name its JSDoc declares. */
function codeWords(sourceFile) {
  const words = new Set(jsDocNames(sourceFile));
  walk(sourceFile, (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) words.add(node.text.replace(/^#/, ''));
    else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (const [word] of node.text.matchAll(WORD)) words.add(word);
    }
  });
  return words;
}

function namesIn(comment) {
  const rejected = new Set([...comment.matchAll(REJECTED_NAME)].map((match) => match[1]));
  const backticked = [...comment.matchAll(BACKTICKED_NAME)].map((match) => match[1]);
  const bare = [
    ...comment
      .replace(/`[^`]*`/g, '')
      .replace(TYPE_PATH, '')
      .replace(FILE_PATH, '')
      .matchAll(BARE_NAME),
  ].map((match) => match[0]);
  return [...new Set([...backticked, ...bare])].filter((name) => !rejected.has(name));
}

/** Only a name the base declared can go stale: a Godot class or a library call is no name of this file. */
export function staleNameFindings(path, baseText, headText) {
  const before = declaredNames(sourceFileOf(path, baseText));
  const after = codeWords(sourceFileOf(path, headText));
  const isGone = (name) => before.has(name) && !after.has(name);
  return commentBlocks(path, headText).flatMap((block) =>
    namesIn(block.lines.join('\n'))
      .filter(isGone)
      .map((name) => ({
        path,
        line: block.startLine,
        rule: 'stale-name',
        message: `\`${name}\` is no longer in this file: say what the code does now`,
      }))
  );
}
