import ts from 'typescript';
import { sourceFileOf } from './commentBlocks.mjs';

function nameOf(node) {
  const name = node.name ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined);
  return name && ts.isIdentifier(name) ? name.text : 'this function';
}

function staleTags(sourceFile, fn) {
  if (fn.parameters.some((parameter) => !ts.isIdentifier(parameter.name))) return [];
  const names = fn.parameters.map((parameter) => parameter.name.text);
  return ts
    .getJSDocTags(fn)
    .filter(ts.isJSDocParameterTag)
    .filter((tag) => {
      const head = ts.isIdentifier(tag.name)
        ? tag.name.text
        : tag.name.left.getText(sourceFile).split('.')[0];
      return !names.includes(head);
    })
    .map((tag) => ({
      line: sourceFile.getLineAndCharacterOfPosition(tag.getStart(sourceFile)).line + 1,
      message: `\`@param ${tag.name.getText(sourceFile)}\` names no parameter of \`${nameOf(fn)}\`, which takes ${names.join(', ') || 'none'}`,
    }));
}

/** Each `@param` of a doc comment that names no parameter of the function below it. */
export function paramNameFindings(path, text) {
  const sourceFile = sourceFileOf(path, text);
  const findings = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node) && 'body' in node) {
      for (const tag of staleTags(sourceFile, node)) findings.push({ path, rule: 'stale-param', ...tag });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}
