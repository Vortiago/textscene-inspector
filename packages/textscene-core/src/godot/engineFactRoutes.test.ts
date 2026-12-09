/**
 * Each engine fact has one declaration under `src/godot/` and one import route, the file that
 * declares it. A copy of an enum, or a re-export beside the declaration, gives a second route that
 * drifts from the first: two cites for one fact, and two places to fix one error.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { TRIVIA } from '@textscene/dev-kit';
import { isProductionSource, walkSources } from '../r3f/testing/sourceScan';
import { GODOT_FILE_CITE_RE } from '../linter/testing/engineCite';
import { NOT_ENGINE_VALUES } from './testing/engineFactCites';

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const previewerSrcDir = resolve(srcDir, '../../textscene-previewer/src');

/** Every production file of core and the previewer, relative to core's `src`, with `/` separators. */
function sourceFiles(): string[] {
  return walkSources([srcDir, previewerSrcDir], isProductionSource).map(({ file }) =>
    relative(srcDir, file).split(sep).join('/')
  );
}

/**
 * Memoised by text, and parsed without parent links, which a sweep never reads. Each sweep first
 * tests the text for the tokens its syntax needs, so it parses only a file that can hold a match:
 * a parse of all 3,100 files takes about 2.5 s, half the limit of one test.
 */
const parsedBySource = new Map<string, ts.SourceFile>();

/** `export {`, `export *` or `export type {`: the start of every re-export. */
const MAY_RE_EXPORT = new RegExp(String.raw`\bexport${TRIVIA}(?:type\b${TRIVIA})?[{*]`);
/** `= {`: the start of every declaration whose initializer is an object literal. */
const MAY_DECLARE_OBJECT = new RegExp(String.raw`=${TRIVIA}\{`);
const MAY_DECLARE_ENUM = /\benum\b/;

function parse(source: string): ts.SourceFile {
  let file = parsedBySource.get(source);
  if (!file) {
    file = ts.createSourceFile('file.ts', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    parsedBySource.set(source, file);
  }
  return file;
}

/** The path a specifier names, relative to `srcDir` and without `.js`, or undefined for a package. */
function resolvedTarget(fromFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  return posix.join(posix.dirname(fromFile), specifier).replace(/\.js$/, '');
}

/** The specifier each imported name came from. */
function importedNames(file: ts.SourceFile): Map<string, string> {
  const specifierByName = new Map<string, string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements)
      specifierByName.set(element.name.text, statement.moduleSpecifier.text);
  }
  return specifierByName;
}

/**
 * The module each re-export reaches: `export { a } from './x'`, and `export { a }` of an imported
 * name. A constant that names an imported fact for its own use (`export const A = B`) is not one.
 */
function reExportedModules(source: string): string[] {
  if (!MAY_RE_EXPORT.test(source)) return [];
  const file = parse(source);
  const imported = importedNames(file);
  const reached: string[] = [];
  for (const statement of file.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      reached.push(statement.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        const specifier = imported.get((element.propertyName ?? element.name).text);
        if (specifier) reached.push(specifier);
      }
    }
  }
  return reached;
}

interface EnumMembers {
  name: string;
  members: ReadonlyMap<string, number>;
}

function integerOf(node: ts.Expression): number | undefined {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isParenthesizedExpression(node)) return integerOf(node.expression);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
    const operand = integerOf(node.operand);
    return operand === undefined ? undefined : -operand;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.LessThanLessThanToken) {
    const [left, right] = [integerOf(node.left), integerOf(node.right)];
    return left === undefined || right === undefined ? undefined : left << right;
  }
  return undefined;
}

/**
 * An object literal whose every member is an integer, which is how `as const` enums are written.
 * Members that are all one letter make it a vector or a colour (`{ x: 1, y: 0 }`), not an enum.
 */
function objectLiteralMembers(
  literal: ts.ObjectLiteralExpression,
  file: ts.SourceFile
): ReadonlyMap<string, number> | undefined {
  const members = new Map<string, number>();
  for (const property of literal.properties) {
    const value = ts.isPropertyAssignment(property) ? integerOf(property.initializer) : undefined;
    const name = property.name?.getText(file).replace(/^['"]|['"]$/g, '');
    if (value === undefined || !name) return undefined;
    members.set(name, value);
  }
  const isCoordinates = [...members.keys()].every((name) => name.length === 1);
  return members.size > 0 && !isCoordinates ? members : undefined;
}

/** The integer-valued `as const` objects a file declares at its top level. */
function objectEnumsIn(source: string): EnumMembers[] {
  if (!MAY_DECLARE_OBJECT.test(source)) return [];
  const objects: EnumMembers[] = [];
  const file = parse(source);
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      let value = initializer;
      while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
      const members =
        value && ts.isObjectLiteralExpression(value) ? objectLiteralMembers(value, file) : undefined;
      if (members && ts.isIdentifier(name)) objects.push({ name: name.text, members });
    }
  }
  return objects;
}

/** The name of each TypeScript `enum` a file declares at its top level, `const enum` included. */
function tsEnumNames(source: string): string[] {
  if (!MAY_DECLARE_ENUM.test(source)) return [];
  return parse(source)
    .statements.filter(ts.isEnumDeclaration)
    .map((declaration) => declaration.name.text);
}

/** A literal, an array of them or an expression of them such as `-1` or `1 << 3`, maybe `as const`. */
function isLiteral(node: ts.Expression): boolean {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))
    return isLiteral(node.expression);
  if (ts.isPrefixUnaryExpression(node)) return isLiteral(node.operand);
  if (ts.isBinaryExpression(node)) return isLiteral(node.left) && isLiteral(node.right);
  if (ts.isArrayLiteralExpression(node)) return node.elements.every(isLiteral);
  if (ts.isObjectLiteralExpression(node))
    return node.properties.every((p) => ts.isPropertyAssignment(p) && isLiteral(p.initializer));
  return (
    ts.isNumericLiteral(node) ||
    ts.isStringLiteralLike(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  );
}

/** The comments directly above a statement, up to a blank line, so a module header cites nothing. */
function attachedComment(source: string, fullStart: number, start: number): string {
  const ranges = ts.getLeadingCommentRanges(source, fullStart) ?? [];
  let attached = '';
  let next = start;
  for (let i = ranges.length - 1; i >= 0; i--) {
    const { pos, end } = ranges[i]!;
    if (/\n[^\S\n]*\n/.test(source.slice(end, next))) break;
    attached = source.slice(pos, end) + attached;
    next = pos;
  }
  return attached;
}

/** Top-level literal constants with a Godot cite above the statement or after it on the line. */
function citedLiteralConstants(source: string): string[] {
  if (!GODOT_FILE_CITE_RE.test(source)) return [];
  const file = parse(source);
  const names: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const lineEnd = source.indexOf('\n', statement.end);
    const comments = [
      attachedComment(source, statement.getFullStart(), statement.getStart(file)),
      source.slice(statement.end, lineEnd < 0 ? undefined : lineEnd),
    ].join('\n');
    if (!GODOT_FILE_CITE_RE.test(comments)) continue;
    for (const { name, initializer } of statement.declarationList.declarations)
      if (ts.isIdentifier(name) && initializer && isLiteral(initializer)) names.push(name.text);
  }
  return names;
}

const spelling = (name: string): string => name.toLowerCase().replace(/_/g, '');

/** True when every member of `candidate` is a member of `engine`, by spelling and value. */
function copiesMembersOf(candidate: EnumMembers, engine: EnumMembers): boolean {
  const engineBySpelling = new Map([...engine.members].map(([name, value]) => [spelling(name), value]));
  return [...candidate.members].every(([name, value]) => engineBySpelling.get(spelling(name)) === value);
}

const isInGodot = (file: string): boolean => file.startsWith('godot/');
const isInGodotGroup = (file: string): boolean => /^godot\/[^/]+\//.test(file);
const read = (file: string): string => readFileSync(resolve(srcDir, file), 'utf8');

describe('detecting a re-export', () => {
  it('sees a re-export from a specifier', () => {
    expect(reExportedModules("export { a } from './x.js';")).toEqual(['./x.js']);
    expect(reExportedModules("export type { A } from './x.js';")).toEqual(['./x.js']);
  });

  it('sees a re-export of an imported name', () => {
    expect(reExportedModules("import { a } from './x.js';\nexport { a };")).toEqual(['./x.js']);
    expect(reExportedModules("import { a as b } from './x.js';\nexport { b };")).toEqual(['./x.js']);
  });

  it('sees a re-export with a comment before its brace or star (edge case)', () => {
    expect(reExportedModules("export /* the enum */ { a } from './x.js';")).toEqual(['./x.js']);
    expect(reExportedModules("export\n// all of it\n* from './x.js';")).toEqual(['./x.js']);
  });

  it('passes a name the file declares itself', () => {
    expect(reExportedModules("import { a } from './x.js';\nconst b = a;\nexport { b };")).toEqual([]);
    expect(reExportedModules("import { a } from './x.js';\nexport const b = a;")).toEqual([]);
  });
});

describe('detecting an engine enum', () => {
  it('names a TypeScript enum, whatever its members hold', () => {
    expect(
      tsEnumNames('export enum E { A, B = 5 }\nconst enum F { C = 1 << 2 }\nenum G { H = "h" }')
    ).toEqual(['E', 'F', 'G']);
  });

  it('reads an as-const object of integers and skips one with other values', () => {
    const objects = objectEnumsIn(
      "const E = { FIRST: 0, SECOND: 1 << 2 } as const;\nconst F = { FIRST: 'x' };"
    );
    expect(objects.map(({ name }) => name)).toEqual(['E']);
    expect(objects[0]?.members).toEqual(
      new Map([
        ['FIRST', 0],
        ['SECOND', 4],
      ])
    );
  });

  it('reads an object declared after another name, or with its brace on the next line (edge case)', () => {
    const objects = objectEnumsIn(
      'const A = 1,\n  E = {\n  FIRST: 0, SECOND: 1 };\nconst F =\n{ FIRST: 0, SECOND: 1 };'
    );
    expect(objects.map(({ name }) => name)).toEqual(['E', 'F']);
  });

  it('counts a spelling that differs by case and underscores as the same member', () => {
    const engine = { name: 'E', members: new Map([['ONE_SHOT', 1]]) };
    expect(copiesMembersOf({ name: 'C', members: new Map([['OneShot', 1]]) }, engine)).toBe(true);
    expect(copiesMembersOf({ name: 'C', members: new Map([['OneShot', 2]]) }, engine)).toBe(false);
  });
});

describe('src/godot is the one route to an engine fact', () => {
  const files = sourceFiles();

  it('finds the source files, so the sweeps cannot pass vacuously', () => {
    expect(files).toContain('godot/math/math.ts');
    expect(files).toContain('linter/validators/commonValidators.ts');
    expect(files).toContain('../../textscene-previewer/src/NodeDetailsPanel/formatters/index.ts');
  });

  /** One violation per re-export in `file` that reaches a file under godot/. */
  const godotReExports = (file: string): string[] =>
    reExportedModules(read(file))
      .filter((specifier) => resolvedTarget(file, specifier)?.startsWith('godot/'))
      .map((specifier) => `${file} re-exports from '${specifier}'`);

  it('is not re-exported by any module outside it', () => {
    const violations = files.filter((file) => !isInGodot(file)).flatMap(godotReExports);
    expect(violations, 'import the fact from the file under godot/ that declares it').toEqual([]);
  });

  it('has no barrel inside a group', () => {
    const violations = files.filter(isInGodotGroup).flatMap(godotReExports);
    expect(violations, 'a group has no barrel (ARCHITECTURE.md)').toEqual([]);
  });

  it('declares each enum as an as-const object, never a TypeScript enum', () => {
    const violations = files.flatMap((file) =>
      tsEnumNames(read(file)).map((name) => `${file} declares enum ${name}`)
    );
    expect(violations, 'declare it as an `as const` object, in godot/ with its Godot cite').toEqual([]);
  });

  // The enum walk over every source sits near 5 s from a cold start, so it carries its own budget.
  it('copies no godot/ enum as an object outside it', () => {
    const engineEnums = files.filter(isInGodot).flatMap((file) =>
      objectEnumsIn(read(file))
        .filter(({ members }) => members.size >= 2)
        .map((found) => ({ ...found, file }))
    );
    const violations = files
      .filter((file) => !isInGodot(file))
      .flatMap((file) =>
        objectEnumsIn(read(file)).flatMap((candidate) => {
          const copied =
            candidate.members.size >= 2 && engineEnums.find((engine) => copiesMembersOf(candidate, engine));
          return copied ? [`${file}: ${candidate.name} copies ${copied.file} ${copied.name}`] : [];
        })
      );
    expect(violations, 'import the enum from godot/ instead').toEqual([]);
  }, 20000);
});

describe('detecting a cited engine constant', () => {
  it('names a literal constant whose comment cites a Godot file', () => {
    expect(citedLiteralConstants('/** `light_storage.h:42`. */\nexport const CAP = 8;')).toEqual(['CAP']);
    expect(citedLiteralConstants("const NAME = 'font'; // button.cpp:286")).toEqual(['NAME']);
    expect(citedLiteralConstants('// sky.glsl\nconst OFF = -1 as const;')).toEqual(['OFF']);
  });

  it('skips a cite in a comment a blank line above, such as a module header (edge case)', () => {
    expect(citedLiteralConstants('/** Ported from `sky.glsl`. */\n\nconst NAME = 1;')).toEqual([]);
    expect(citedLiteralConstants('// sky.glsl\n\n// Ours.\nconst NAME = 1;')).toEqual([]);
    expect(citedLiteralConstants('// Ours, after\n// `sky.glsl:3`.\nconst NAME = 1;')).toEqual(['NAME']);
  });

  it('names an array of literals and an expression of literals', () => {
    expect(citedLiteralConstants('const A: number[] = [0, 0]; // control.h:205')).toEqual(['A']);
    expect(citedLiteralConstants('// sdfgi.glsl:12\nconst SIZE = 128 / 16;')).toEqual(['SIZE']);
    expect(citedLiteralConstants('/** `a.h:3`. */\nconst BIT = 1 << 3;')).toEqual(['BIT']);
  });

  it('names an object of literals', () => {
    expect(citedLiteralConstants('/** `a.h:48`. */\nconst ZERO = { x: 0, y: 0 };')).toEqual(['ZERO']);
  });

  it('skips a computed value, a constant with no cite and a cite on another statement (edge case)', () => {
    expect(citedLiteralConstants('/** `a.cpp:1`. */\nconst A = 2 * B;')).toEqual([]);
    expect(citedLiteralConstants('/** `a.cpp:1`. */\nconst A = [B, 1];')).toEqual([]);
    expect(citedLiteralConstants('/** `a.cpp:1`. */\nconst A = { x: B, ...C };')).toEqual([]);
    expect(citedLiteralConstants('/** Our own choice. */\nconst B = 3;')).toEqual([]);
    expect(citedLiteralConstants('const C = 1; // ours\n/** `a.h:2`. */\nconst D = f();')).toEqual([]);
  });
});

describe('src/godot declares each cited engine constant', () => {
  const files = sourceFiles().filter((file) => !isInGodot(file));
  const exemptSites = Object.keys(NOT_ENGINE_VALUES);
  const found = files.flatMap((file) => citedLiteralConstants(read(file)).map((name) => `${file}:${name}`));

  it('has none outside it, except a value that is not an engine value', () => {
    const allowed = new Set(exemptSites);
    const violations = found.filter((site) => !allowed.has(site));
    expect(violations, 'declare the fact under godot/ with its cite, and import it').toEqual([]);
  }, 20000);

  it('lists no exemption that no longer declares a cited constant', () => {
    const stale = exemptSites.filter((site) => !found.includes(site));
    expect(stale, 'remove the entry: the constant moved or lost its cite').toEqual([]);
  }, 20000);
});
