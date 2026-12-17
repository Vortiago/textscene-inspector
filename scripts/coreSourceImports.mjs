import ts from 'typescript';

const CORE_SOURCE = /textscene-core\/src\//;

/**
 * @typedef {{ specifier: string, names: string[] }} CoreImport
 */

/** The binding names a destructuring pattern takes from a module. */
function patternNames(pattern) {
  return pattern.elements
    .filter((element) => !element.dotDotDotToken)
    .map((element) => {
      const key = element.propertyName ?? element.name;
      return ts.isStringLiteral(key) || ts.isIdentifier(key) ? key.text : key.getText();
    });
}

/** The `.Name` reads of `identifier` in `source`. */
function memberReads(source, identifier) {
  const names = new Set();
  const visit = (node) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === identifier
    ) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...names];
}

/** `import(<core source>)`, under any `await` or parentheses. */
function coreDynamicImport(node) {
  let expression = node;
  while (expression && (ts.isAwaitExpression(expression) || ts.isParenthesizedExpression(expression))) {
    expression = expression.expression;
  }
  if (!expression || !ts.isCallExpression(expression)) return null;
  if (expression.expression.kind !== ts.SyntaxKind.ImportKeyword) return null;
  const [argument] = expression.arguments;
  if (!argument || !ts.isStringLiteralLike(argument) || !CORE_SOURCE.test(argument.text)) return null;
  return argument.text;
}

/** The imports of a core source file in a module's text, static and `await import()` alike. */
export function coreImportsOf(text) {
  const source = ts.createSourceFile('module.mjs', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {CoreImport[]} */
  const imports = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (CORE_SOURCE.test(specifier) && clause && !clause.isTypeOnly) {
        const names = clause.name ? ['default'] : [];
        const bindings = clause.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) {
            if (!element.isTypeOnly) names.push((element.propertyName ?? element.name).text);
          }
        } else if (bindings && ts.isNamespaceImport(bindings)) {
          names.push(...memberReads(source, bindings.name.text));
        }
        imports.push({ specifier, names });
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const specifier = coreDynamicImport(node.initializer);
      if (specifier) {
        const names = ts.isObjectBindingPattern(node.name)
          ? patternNames(node.name)
          : memberReads(source, node.name.getText());
        imports.push({ specifier, names });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return imports;
}

/**
 * The value names each of `files` exports, `export *` followed, from one program over them.
 *
 * @param {string[]} files absolute paths of core source files
 * @returns {Map<string, Set<string>>}
 */
export function exportsOf(files) {
  const program = ts.createProgram(files, {
    allowJs: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    jsx: ts.JsxEmit.ReactJSX,
  });
  const checker = program.getTypeChecker();
  const exports = new Map();
  for (const file of files) {
    const source = program.getSourceFile(file);
    const symbol = source && checker.getSymbolAtLocation(source);
    exports.set(file, new Set(symbol ? checker.getExportsOfModule(symbol).map((s) => s.name) : []));
  }
  return exports;
}

/** The relative specifiers of a module's value imports and re-exports, which plain Node loads. */
export function relativeValueImportsOf(text) {
  const source = ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  return source.statements.flatMap((statement) => {
    const isImport = ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly;
    const isReExport = ts.isExportDeclaration(statement) && !statement.isTypeOnly;
    const specifier = (isImport || isReExport) && statement.moduleSpecifier;
    return specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith('.')
      ? [specifier.text]
      : [];
  });
}
