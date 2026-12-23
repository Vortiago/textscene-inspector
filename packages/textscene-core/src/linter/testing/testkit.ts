/**
 * Shared test kit for linter slice tests: the TSCN grammar lives here once, and
 * each slice carries only its per-property data. It imports only the React- and
 * THREE-free `Linter`, and `src/**\/testing/**` keeps it out of the build.
 */

import { describe, it, expect } from 'vitest';
import { Linter } from '../Linter.js';
import { FILE_DIAGNOSTICS } from '../fileDiagnostics.js';
import { isFormatCheckName } from './ruleNames.js';
import { declaredArms } from './declaredArms.js';
import { recordTier } from './titleTier.js';
import { formatErrorsOf } from './tierLists.js';
import type { Diagnostic, Severity } from '../types.js';

/** A property value: rendered verbatim if a string, else `String(value)`. */
export type PropValue = string | number | boolean;

/** Render one `key = value` line. Strings pass through verbatim (the author owns quoting/literals). */
function renderValue(value: PropValue): string {
  return typeof value === 'string' ? value : String(value);
}

export interface NodeOptions {
  /** Node name (irrelevant to validation; defaults to the type). */
  name?: string;
  /** Parent path, such as `'.'` for a child of the root node. Omitted, a root node. */
  parent?: string;
  /** The names in the `node_paths=` list. Omitted, a heading with no list. */
  nodePaths?: readonly string[];
}

/** Build one `[node ...]` heading plus its property lines (no trailing blank line). */
export function node(type: string, props: Record<string, PropValue> = {}, options: NodeOptions = {}): string {
  const name = options.name ?? type;
  return heading(`name="${name}" type="${type}"`, props, options);
}

/**
 * A heading with no `type=`, whose type lives in the referenced PackedScene:
 * `[node name="X" parent="." instance=ExtResource("id")]`. It and
 * {@link override} are shapes every `*-invalid-parent` rule stays silent about,
 * and a hand copy with a wrong attribute tests nothing.
 */
export function instanced(name: string, options: NodeOptions & { id?: string } = {}): string {
  const id = options.id ?? PACKED_SCENE_ID;
  return heading(`name="${name}" instance=ExtResource("${id}")`, {}, options);
}

/**
 * `[node name="X" parent="Y" index="0"]`: a property override on a node inside an
 * instance, where the parser's index fallback supplies a type-shaped `"0"`.
 */
export function override(name: string, index = 0, options: NodeOptions = {}): string {
  return heading(`name="${name}" index="${index}"`, {}, options);
}

function heading(attributes: string, props: Record<string, PropValue>, options: NodeOptions): string {
  // `!== undefined`, not truthiness: Godot reads an empty `parent=""`
  // differently from no `parent` at all.
  const parentAttr = options.parent !== undefined ? ` parent="${options.parent}"` : '';
  const listed = options.nodePaths?.map((name) => `"${name}"`).join(', ');
  const nodePathsAttr = listed === undefined ? '' : ` node_paths=PackedStringArray(${listed})`;
  const lines = Object.entries(props).map(([key, value]) => `${key} = ${renderValue(value)}`);
  return [`[node ${attributes}${parentAttr}${nodePathsAttr}]`, ...lines].join('\n');
}

/**
 * Build one `[sub_resource ...]` heading plus its property lines. Validated
 * through the same `findValidator` as the node half.
 */
export function subResource(type: string, props: Record<string, PropValue> = {}, id = 'Res_1'): string {
  const heading = `[sub_resource type="${type}" id="${id}"]`;
  const lines = Object.entries(props).map(([key, value]) => `${key} = ${renderValue(value)}`);
  return [heading, ...lines].join('\n');
}

/** The canonical accept-case children for physics bodies (a child CollisionShape). */
export const collisionShape2d = node('CollisionShape2D', {}, { parent: '.' });
export const collisionShape3d = node('CollisionShape3D', {}, { parent: '.' });

/** A resolvable `AudioStream` ext_resource block (id `1_abc`) for AudioStreamPlayer scenes. */
export const audioStream = '[ext_resource type="AudioStream" path="res://sound.ogg" id="1_abc"]';

const PACKED_SCENE_ID = '1_body';
/** The `PackedScene` ext_resource {@link instanced} refers to by default. */
export const packedScene = `[ext_resource type="PackedScene" path="res://body.tscn" id="${PACKED_SCENE_ID}"]`;

/** Compose node blocks into a full scene with the `[gd_scene format=3]` header. */
export function scene(...blocks: string[]): string {
  return `[gd_scene format=3]\n\n${blocks.join('\n\n')}\n`;
}

/** Lint content with a fresh Linter (each call is isolated, mirroring `beforeEach`). */
export function lint(content: string): Diagnostic[] {
  return new Linter().lint(content);
}

/** The diagnostics one rule raises for the content, none when it stays silent. */
export function lintRule(content: string, ruleName: string): Diagnostic[] {
  return lint(content).filter((d) => d.ruleName === ruleName);
}

/** Assert the scene is clean (no diagnostics). */
export function expectClean(content: string): void {
  expect(lint(content)).toHaveLength(0);
}

export interface DiagnosticExpectation {
  /** Find the diagnostic whose message mentions this property name. */
  prop?: string;
  /** Find the diagnostic with this exact rule name. */
  ruleName?: string;
  /** Assert the found diagnostic's tier or, in a negative, the tier that none may have. */
  severity?: Severity;
  /** Assert the found diagnostic's node type. */
  nodeType?: string;
  /** Assert the found diagnostic's message contains each substring. */
  contains?: string[];
}

/**
 * Every diagnostic `where` could be naming, by the fields that identify one.
 * `prop` is a message substring, which can match every resource slot or a whole
 * property family, so this returns the set for the caller to narrow.
 */
function candidates(diagnostics: Diagnostic[], where: DiagnosticExpectation): Diagnostic[] {
  return diagnostics.filter(
    (d) =>
      (where.ruleName === undefined || d.ruleName === where.ruleName) &&
      (where.prop === undefined || d.message.includes(where.prop))
  );
}

/** The asserted fields: what narrows a family down to the diagnostic under test. */
function matchesAsserted(d: Diagnostic, where: DiagnosticExpectation): boolean {
  return (
    (where.severity === undefined || d.severity === where.severity) &&
    (where.nodeType === undefined || d.nodeType === where.nodeType) &&
    (where.contains ?? []).every((substring) => d.message.includes(substring))
  );
}

function describe1(d: Diagnostic): string {
  return `[${d.severity}] ${d.ruleName} (${d.nodeType}): ${d.message}`;
}

/** Why a `where` failed, listing the near-misses so the tier and rule are visible. */
function locateHint(where: DiagnosticExpectation, named: Diagnostic[]): string {
  const asked = JSON.stringify(where);
  if (named.length === 0) return `no diagnostic matches ${asked}`;
  return `${asked} must identify ONE claim; by prop/ruleName there are ${named.length}:\n  ${named.map(describe1).join('\n  ')}`;
}

/**
 * Assert the scene produces exactly one claim matching `where`, not the first
 * hit, and return its diagnostic. `ruleName`, `severity` and `contains` narrow
 * the set before it is counted. It counts distinct messages, since a rule that
 * reports once per node repeats the same sentence.
 */
export function expectDiagnostic(content: string, where: DiagnosticExpectation): Diagnostic {
  if (where.severity !== undefined) recordTier(where.severity);
  const diagnostics = lint(content);
  expect(diagnostics.length, 'the scene produced no diagnostics at all').toBeGreaterThan(0);
  const named = candidates(diagnostics, where);
  const matched = named.filter((d) => matchesAsserted(d, where));
  expect([...new Set(matched.map((d) => d.message))], locateHint(where, named)).toHaveLength(1);
  return matched[0]!;
}

/**
 * The diagnostics that mean a heading never entered the tree. A negative
 * assertion over one proves nothing, since phase 2 runs no rule on a stranded
 * node. {@link node} omits `parent=` unless asked, which strands a second
 * heading, and a first heading's path resolves against `.`, not the root's name.
 */
const STRANDED_RULES: readonly string[] = [
  FILE_DIAGNOSTICS.nodeWithoutParent,
  FILE_DIAGNOSTICS.unresolvedParentPath,
  FILE_DIAGNOSTICS.emptyParentPath,
  FILE_DIAGNOSTICS.rootDeclaresParent,
].map((arm) => arm.ruleName);

function expectEveryHeadingPlaced(diagnostics: Diagnostic[]): void {
  const stranded = diagnostics
    .filter((d) => STRANDED_RULES.includes(d.ruleName))
    .map((d) => `${d.ruleName}: ${d.nodeName}`);
  expect(stranded).toEqual([]);
}

/** Every tier that a declared arm gives `ruleName`. */
function declaredTiers(ruleName: string): Severity[] {
  return declaredArms()
    .filter((arm) => arm.ruleName === ruleName)
    .map((arm) => arm.severity);
}

/**
 * Refuse a negative at a tier that nothing can report, since it cannot fail.
 * Only `error` goes without a rule name, because a message substring cannot say
 * whose tier applies. A validator's `format:<key>` reaches `warning` where a hint
 * bounds the value, and `strict-parser` reaches it on a heading Godot drops.
 */
function expectTierReachable(ruleName: string | undefined, severity: Severity): void {
  if (ruleName !== undefined && isFormatCheckName(ruleName)) {
    expect(['error', 'warning'], `a format check reports only error or warning, not ${severity}`).toContain(
      severity
    );
    return;
  }
  if (ruleName === undefined) {
    expect(
      severity,
      `only error is reachable without a declared arm; name the rule that reports ${severity}`
    ).toBe('error');
    return;
  }
  expect(
    declaredTiers(ruleName),
    `'${ruleName}' declares no ${severity} arm, so a negative at ${severity} cannot fail`
  ).toContain(severity);
}

/**
 * Assert no diagnostic matching `where` is present (other diagnostics may exist).
 * With a `severity`, assert none at that tier, after `expectTierReachable` passes.
 */
export function expectNoDiagnostic(content: string, where: DiagnosticExpectation): void {
  const diagnostics = lint(content);
  expectEveryHeadingPlaced(diagnostics);
  const { severity } = where;
  if (severity !== undefined) expectTierReachable(where.ruleName, severity);
  // Match on the identity fields only, plus a tier the caller names. A negative
  // quantifier over a family is the stronger claim, and narrowing it by the
  // other asserted fields would turn "no diagnostic for this property" into
  // "none with that node type".
  const present = candidates(diagnostics, where).filter(
    (d) => severity === undefined || d.severity === severity
  );
  expect(present.map(describe1)).toEqual([]);
}

/**
 * Assert the scene produces no *error*-severity diagnostics (warnings tolerated).
 * Optionally narrow to errors mentioning a property (`prop`) or with a given `ruleName`,
 * such as `{ ruleName: 'format:fov' }` for "no format error on `fov`".
 */
export function expectNoErrors(content: string, where: DiagnosticExpectation = {}): void {
  expectNoDiagnostic(content, { prop: where.prop, ruleName: where.ruleName, severity: 'error' });
}

/** Assert the scene has no format error: no syntax error and no validator refusal (warnings tolerated). */
export function expectNoFormatErrors(content: string): void {
  const diagnostics = lint(content);
  expectEveryHeadingPlaced(diagnostics);
  expect(formatErrorsOf(diagnostics).map(describe1)).toEqual([]);
}

/** Assert at least one diagnostic of the given severity is present. */
export function expectSeverity(content: string, severity: Severity): void {
  recordTier(severity);
  expect(lint(content).some((d) => d.severity === severity)).toBe(true);
}

/** One rejected value plus the message substrings its diagnostic must contain. */
export interface InvalidCase {
  value: PropValue;
  contains?: string[];
  /** Also require the located diagnostic to carry this rule, such as `'format:fov'`. */
  ruleName?: string;
  /**
   * Also require the located diagnostic to carry this severity. The DSL derives
   * the tier from `enforced` or `hinted` (ADR-0032), so a flipped tier passes
   * every global guard, and only this second statement of it can break.
   */
  severity?: Severity;
}

/**
 * Assert one invalid case's diagnostic: the whole body of every generated reject `it`. It finds the
 * diagnostic by property name, and by rule name when the case sets one, plus every required
 * substring, never a bare count. Exported so a test drives it directly and every declared field is
 * proven to still bite.
 */
export function expectInvalidCase(content: string, prop: string, invalid: InvalidCase): Diagnostic {
  return expectDiagnostic(content, {
    prop,
    ruleName: invalid.ruleName,
    contains: invalid.contains,
    severity: invalid.severity,
  });
}

/**
 * How a valid value is asserted:
 * - `'clean'` (default): the scene must produce zero diagnostics.
 * - `'no-error'`: the scene must produce no *error*-severity diagnostics, but may
 *   warn or info, for properties whose valid values legitimately trigger a warning.
 */
export type AcceptMode = 'clean' | 'no-error';

/** A single property's accept/reject table. */
export interface PropertyCase {
  /** The property under test. */
  prop: string;
  /** Values that must satisfy the accept mode. */
  valid?: PropValue[];
  /** Values that must produce a diagnostic mentioning `prop`. */
  invalid?: InvalidCase[];
  /**
   * Extra properties added to the accept-case node so it is otherwise valid,
   * written above the property under test: Godot replays properties in file
   * order (packed_scene.cpp:492), so `frame = 3` above `hframes = 4` is refused.
   */
  with?: Record<string, PropValue>;
  /** Override the table-level accept mode for this property. */
  acceptMode?: AcceptMode;
}

export interface PropertyValidationOptions {
  /** The node type whose properties are being validated. */
  nodeType: string;
  /**
   * A child block appended to accept-case scenes so unrelated "needs a child"
   * semantic rules stay quiet, such as `collisionShape2d`.
   */
  acceptChild?: string;
  /**
   * Blocks placed before the node under test in every scene, such as a
   * `[sub_resource]` shape and the parent body a CollisionShape hangs off. Do not
   * combine a parentless `prefix` node with `acceptChild`: the child's
   * `parent="."` binds to the prefix node, not the node under test.
   */
  prefix?: string[];
  /** Heading options for the node under test, such as `{ parent: '.' }` to child it under a `prefix` body. */
  nodeOptions?: NodeOptions;
  /** Properties merged into every accept-case node so it is otherwise valid (per-case `with` overrides). */
  baseProps?: Record<string, PropValue>;
  /** Default accept mode for all cases (default `'clean'`; per-case `acceptMode` overrides). */
  acceptMode?: AcceptMode;
}

/**
 * The same accept/reject table, driven through a `[sub_resource]` section plus a
 * root node, since a scene without one lints differently. A resource has no
 * place in the tree, so `runPropertyValidation`'s parent and child options stay out.
 */
export function runResourcePropertyValidation(
  resourceType: string,
  cases: PropertyCase[],
  options: {
    acceptMode?: AcceptMode;
    /** Blocks placed before the resource in every scene: the resources its reference cases name. */
    prefix?: string[];
  } = {}
): void {
  const root = node('Node3D', {}, { name: 'Root' });
  const prefix = options.prefix ?? [];
  for (const propCase of cases) {
    const mode = propCase.acceptMode ?? options.acceptMode ?? 'clean';
    describe(`${resourceType}.${propCase.prop} validation`, () => {
      for (const value of propCase.valid ?? []) {
        it(`accepts ${renderValue(value)}`, () => {
          const content = scene(
            ...prefix,
            subResource(resourceType, { ...propCase.with, [propCase.prop]: value }),
            root
          );
          if (mode === 'no-error') expectNoErrors(content);
          else expectClean(content);
        });
      }
      for (const invalid of propCase.invalid ?? []) {
        it(`rejects ${renderValue(invalid.value)}`, () => {
          const content = scene(
            ...prefix,
            subResource(resourceType, { [propCase.prop]: invalid.value }),
            root
          );
          expectInvalidCase(content, propCase.prop, invalid);
        });
      }
    });
  }
}

/**
 * Drive a property accept/reject table through the full Linter: one
 * `describe('<prop> validation')` per case, with an `it` per valid value (clean,
 * or no-error per the accept mode) and per invalid value (its diagnostic).
 */
export function runPropertyValidation(options: PropertyValidationOptions, cases: PropertyCase[]): void {
  const { nodeType, acceptChild, prefix = [], nodeOptions = {}, baseProps } = options;
  for (const propCase of cases) {
    const mode = propCase.acceptMode ?? options.acceptMode ?? 'clean';
    describe(`${propCase.prop} validation`, () => {
      for (const value of propCase.valid ?? []) {
        it(`accepts ${renderValue(value)}`, () => {
          const underTest = node(
            nodeType,
            { ...baseProps, ...propCase.with, [propCase.prop]: value },
            nodeOptions
          );
          const content = scene(...prefix, underTest, ...(acceptChild ? [acceptChild] : []));
          if (mode === 'no-error') expectNoErrors(content);
          else expectClean(content);
        });
      }
      for (const invalid of propCase.invalid ?? []) {
        it(`rejects ${renderValue(invalid.value)}`, () => {
          const underTest = node(nodeType, { [propCase.prop]: invalid.value }, nodeOptions);
          expectInvalidCase(scene(...prefix, underTest), propCase.prop, invalid);
        });
      }
    });
  }
}
