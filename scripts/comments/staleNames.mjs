import ts from 'typescript';
import { commentBlocks, sourceFileOf } from './commentBlocks.mjs';

const BACKTICKED_NAME = /`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`/g;
/** A word a reader takes for an identifier: `camelCase`, or `PascalCase` with a second capital. */
const BARE_NAME = /(?<![\w$`.'"-])(?:[a-z]+[A-Z][\w$]*|[A-Z][a-z\d]+[A-Z][\w$]*)(?![\w$`'"-])/g;
/** The rejected choice in "`X`, not `Y`: reason" names code that is gone on purpose. */
const REJECTED_NAME = /\bnot `([A-Za-z_$][\w$]*)/g;
/** The path of a JSDoc type names a file, and the type itself comes before or after it. */
const TYPE_PATH = /\bimport\((['"])[^'"]*\1\)|@import\b[^'"]*(['"])[^'"]*\2/g;
/** A path or a file name in a sentence. The extension tells it from two names with a slash between them. */
const FILE_PATH = /[\w@./-]*\w\.(?:[cm]?[jt]sx?|json|md|css|gdshader|tscn)\b/g;
const WORD = /[A-Za-z_$][\w$]*/g;

/** Calls `visit` with `node` and with each node below it. */
function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

const declaresTypes = (tag) =>
  ts.isJSDocImportTag(tag) || ts.isJSDocTypedefTag(tag) || ts.isJSDocCallbackTag(tag);

/** The JSDoc tags that import a type or declare one: the tree holds them apart from the code. */
function typeDeclarations(sourceFile) {
  const tags = [];
  walk(sourceFile, ({ jsDoc = [] }) => {
    for (const { tags: ofBlock = [] } of jsDoc) tags.push(...ofBlock.filter(declaresTypes));
  });
  return tags;
}

const isDeclaredName = (node) =>
  ts.isIdentifier(node) && ts.isDeclaration(node.parent) && node.parent.name === node;

/** The names that the code or its JSDoc declares or imports, which a comment may name as this file's own. */
function declaredNames(sourceFile) {
  const names = new Set();
  for (const root of [sourceFile, ...typeDeclarations(sourceFile)])
    walk(root, (node) => isDeclaredName(node) && names.add(node.text));
  return names;
}

/** Every identifier of the code, every word of its strings and every name its JSDoc declares. */
function codeWords(sourceFile) {
  const words = new Set();
  walk(sourceFile, (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) words.add(node.text.replace(/^#/, ''));
    else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (const [word] of node.text.matchAll(WORD)) words.add(word);
    }
  });
  // A type that a tag only refers to is no name of the file.
  for (const tag of typeDeclarations(sourceFile))
    walk(tag, (node) => isDeclaredName(node) && words.add(node.text));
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
