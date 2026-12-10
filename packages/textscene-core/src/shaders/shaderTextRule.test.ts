import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const shadersDir = dirname(fileURLToPath(import.meta.url));

/** three's ways to hand it shader text, by the name a file imports or calls. */
const TEXT_ESCAPES = new Set([
  'glslFn',
  'wgslFn',
  'glsl',
  'wgsl',
  'js',
  'code',
  'CodeNode',
  'FunctionNode',
  'ShaderMaterial',
  'RawShaderMaterial',
  'onBeforeCompile',
  'addLineFlowCode',
  'addFlowCode',
  'getMethod',
]);

/** Three's methods a Node subclass overrides to write its own text into the builder's code. */
const TEXT_WRITING_METHODS = new Set(['generate', 'generateSnippet']);

/** A subclass that writes text into the builder's code would go around three's TSL nodes. */
const NODE_SUBCLASSES_ALLOWED: Readonly<Record<string, string>> = {
  WholeArray: 'generate() returns the build of the TSL node it wraps and changes only its type',
  FragmentOnlyNode: 'generate() returns the build of one of two TSL nodes, picked by the stage',
  FlatVarying:
    "generate() asks three's builder for the varying with flat interpolation, then builds as PropertyNode",
  ScreenTextureNode: 'generate() returns the build of the TSL node its setup() returns',
  RowsOffsetNode:
    "generate() negates the row of a flipped read's constant offset, which TSL would hold in a variable",
  ThreeFlipNode:
    "generate() returns the build of three's flip uniform, which three makes after the read's setup(), or false",
  RowSlotNode:
    "generate() indexes a row of a block of rows, `block[row].s[slot]`: three's UniformArrayNode has no struct element",
  ComparedTextureNode:
    "generateSnippet() compares at level 0 as Godot does, which three's generateTextureCompare cannot write",
};

const isTextWritingMethod = (member: ts.ClassElement, file: ts.SourceFile): member is ts.MethodDeclaration =>
  ts.isMethodDeclaration(member) && TEXT_WRITING_METHODS.has(member.name.getText(file));

/** A `gl_` name is left out: the template stages read `gl_FragCoord` and the rest as input names. */
const SHADER_SOURCE =
  /\w\s*\(\s*\$\{|bitcast<|\b[biu]?vec[234]<|\bmat[234]x[234]<|#version|\bvoid\s+main\b|\bfn\s+\w+\s*\(|\blayout\s*\(|\breturn\s+[^;]*;/;

/** A breach of the rule: the file, the line and what it does. */
type Breach = string;

const isThreeImport = (node: ts.Node): node is ts.ImportDeclaration =>
  ts.isImportDeclaration(node) &&
  ts.isStringLiteral(node.moduleSpecifier) &&
  /^three(\/|$)/.test(node.moduleSpecifier.text);

/** The text of a string or template literal, with each interpolation as `${}`. */
function literalText(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node))
    return node.head.text + node.templateSpans.map((span) => `\${}${span.literal.text}`).join('');
  return undefined;
}

/** The breaches of the rule in the source `text` of the file `name`, or none off the emit path. */
export function shaderTextBreaches(name: string, text: string): Breach[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  if (!file.statements.some(isThreeImport)) return [];
  const breaches: Breach[] = [];
  const at = (node: ts.Node, what: string) =>
    breaches.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
  /** The bodies of the reviewed text writers, whose text the allow list gives a reason for. */
  const reviewedWriters = new Set<ts.Node>();
  const isInReviewedWriter = (node: ts.Node): boolean =>
    node.parent !== undefined && (reviewedWriters.has(node.parent) || isInReviewedWriter(node.parent));
  const visit = (node: ts.Node) => {
    if (
      ts.isImportSpecifier(node) &&
      isThreeImport(node.parent.parent.parent) &&
      TEXT_ESCAPES.has(node.name.text)
    )
      at(node, `imports three's text escape ${node.name.text}`);
    if (ts.isPropertyAccessExpression(node) && TEXT_ESCAPES.has(node.name.text))
      at(node, `calls three's text escape ${node.name.text}`);
    if (ts.isClassDeclaration(node) && node.heritageClauses && node.name) {
      const className = node.name.text;
      const writers = node.members.filter((member) => isTextWritingMethod(member, file));
      if (className in NODE_SUBCLASSES_ALLOWED) writers.forEach((writer) => reviewedWriters.add(writer));
      else
        writers.forEach((writer) =>
          at(node, `defines ${writer.name.getText(file)}() in the Node subclass ${className}`)
        );
    }
    const literal = literalText(node);
    if (literal !== undefined && SHADER_SOURCE.test(literal) && !isInReviewedWriter(node))
      at(node, `holds shader source ${JSON.stringify(literal.slice(0, 60))}`);
    if (!ts.isTemplateExpression(node)) ts.forEachChild(node, visit);
    else node.templateSpans.forEach((span) => visit(span.expression));
  };
  visit(file);
  return breaches;
}

/** Each source file of the module but a test and a test kit. */
const moduleFiles = readdirSync(shadersDir, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.ts$/.test(name) && !/\.(test|testkit)\.ts$/.test(name))
  .map((name) => join(shadersDir, name));

describe('shader text rule (ADR-0074)', () => {
  it('finds no shader text in the emit path', () => {
    const breaches = moduleFiles.flatMap((file) =>
      shaderTextBreaches(relative(shadersDir, file), readFileSync(file, 'utf8'))
    );

    expect(breaches).toEqual([]);
  });

  it('reads the emit path as the files that import three', () => {
    const emitPath = moduleFiles.filter((file) =>
      ts
        .createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
        .statements.some(isThreeImport)
    );

    expect(emitPath.map((file) => relative(shadersDir, file))).toContain('language/emitBuiltIn.ts');
  });

  it('finds each breach in a node that writes its call as text', () => {
    const fixture = readFileSync(join(shadersDir, 'shaderTextRule.fixtures/textWritingNode.txt'), 'utf8');

    const breaches = shaderTextBreaches('textWritingNode.ts', fixture).map((breach) =>
      breach.replace(/^\S+ /, '')
    );

    expect(breaches).toEqual([
      "imports three's text escape glslFn",
      'defines generate() in the Node subclass BuiltInCallNode',
      "calls three's text escape addLineFlowCode",
      'holds shader source "${} = modf( ${} ).whole"',
      'holds shader source "round( ${} )"',
      'holds shader source "vec2<f32>( bitcast<f32>( 0x7f800000u ) )"',
      'holds shader source "float f(float x) { return x; }"',
      'defines generateSnippet() in the Node subclass LevelCompareNode',
    ]);
  });

  it('finds nothing in a file that imports no three', () => {
    expect(shaderTextBreaches('parse.ts', "const message = 'return sin(a);';")).toEqual([]);
  });
});
