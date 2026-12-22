import ts from 'typescript';
import { commentBlocks, sourceFileOf } from './commentBlocks.mjs';

const BACKTICKED_NAME = /`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`/g;
/** A word a reader takes for an identifier: `camelCase`, or `PascalCase` with a second capital. */
const BARE_NAME = /(?<![\w$`.'"-])(?:[a-z]+[A-Z][\w$]*|[A-Z][a-z\d]+[A-Z][\w$]*)(?![\w$`'"-])/g;
/** The rejected choice in "`X`, not `Y`: reason" names code that is gone on purpose. */
const REJECTED_NAME = /\bnot `([A-Za-z_$][\w$]*)/g;
/** The path of a JSDoc type names a file, and the type itself comes before or after it. */
const TYPE_PATH = /\bimport\((['"])[^'"]*\1\)|@import\b[^'"]*(['"])[^'"]*\2/g;
const WORD = /[A-Za-z_$][\w$]*/g;

/** The names the code declares or imports, which a comment may name as this file's own. */
function declaredNames(sourceFile) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node) && ts.isDeclaration(node.parent) && node.parent.name === node) {
      names.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

const declaresTypes = (tag) =>
  ts.isJSDocImportTag(tag) || ts.isJSDocTypedefTag(tag) || ts.isJSDocCallbackTag(tag);

/** The JSDoc tags of a node that import a type or declare one, which the tree holds apart from the code. */
const typeDeclarationsOf = ({ jsDoc = [] }) => jsDoc.flatMap(({ tags = [] }) => tags.filter(declaresTypes));

/** Every identifier of the code, and every word of its strings, which name code too. */
function codeWords(sourceFile) {
  const words = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) words.add(node.text.replace(/^#/, ''));
    else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      for (const [word] of node.text.matchAll(WORD)) words.add(word);
    }
    typeDeclarationsOf(node).forEach(visit);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return words;
}

function namesIn(comment) {
  const rejected = new Set([...comment.matchAll(REJECTED_NAME)].map((match) => match[1]));
  const backticked = [...comment.matchAll(BACKTICKED_NAME)].map((match) => match[1]);
  const bare = [
    ...comment
      .replace(/`[^`]*`/g, '')
      .replace(TYPE_PATH, '')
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
