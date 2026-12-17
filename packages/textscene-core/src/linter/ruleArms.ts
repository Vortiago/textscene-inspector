/**
 * A **Rule arm**: one diagnostic a rule can report, declared once, so `check`
 * reports through it and `armEmits` derives `emits` from it. A rule therefore
 * cannot report a name or a severity its `emits` omits. The ESLint rule-arm guard
 * refuses a diagnostic built any other way.
 */

import {
  severityFixedBy,
  type Diagnostic,
  type EmitGrounding,
  type RuleArm,
  type RuleMeta,
} from './types.js';
import type { RawNode } from '../parser/types.js';
import type { IndexedFamily } from '../godot/classdb/indexedFamily.js';

export type { RuleArm } from './types.js';

/**
 * Arms an instance may or may not carry, in declaration order. A record, not an
 * array: `check` keeps its own control flow and names the arm it reports.
 */
export type RuleArms<K extends string> = Readonly<Partial<Record<K, RuleArm>>>;

/** Every grounding but `engine`, whose kind alone fixes the severity (`severityFixedBy`). */
type FixedGrounding = Exclude<EmitGrounding, { kind: 'engine' }>;

/**
 * The arm for `ruleName`, at the severity its grounding fixes. Only an `engine`
 * arm writes its severity, because only its cited line can decide it.
 */
export function groundedArm(ruleName: string, grounding: FixedGrounding): RuleArm {
  return { severity: severityFixedBy(grounding)!, ruleName, grounding };
}

/** @canonical The error arm of a declared indexed family's writes at or past its count, grounded where `_set` drops them */
export function pastCountArm(family: IndexedFamily, ruleName: string): RuleArm {
  return { severity: 'error', ruleName, grounding: { kind: 'engine', at: family.outOfBounds.at } };
}

/** The `emits` list these arms declare: every arm this instance has. */
export function armEmits<K extends string>(arms: RuleArms<K>): NonNullable<RuleMeta['emits']> {
  return Object.values<RuleArm | undefined>(arms).filter((arm) => arm !== undefined);
}

/**
 * The stand-in subject for a heading that is no node, such as `[connection]` or `[editable]`: a diagnostic
 * names a subject, and such a heading belongs to none.
 */
export function headingSubject(type: string): { name: string; type: string } {
  return { name: `<${type}>`, type };
}

/**
 * `arm`'s diagnostic for `node`, the one conversion from arm to report. Fields
 * are named, not spread, or the compiler lets `grounding` ship to every caller.
 * A rule passes no `location`: it reaches its subject through the tree, which
 * carries no lines, and `Linter` puts the report on the node's heading.
 */
export function armDiagnostic(
  arm: RuleArm,
  node: Pick<RawNode, 'name' | 'type'>,
  message: string,
  location?: Diagnostic['location']
): Diagnostic {
  return {
    severity: arm.severity,
    message,
    nodeName: node.name,
    // A heading stating no type has none to report, and an empty string reads
    // in the CLI as a node with an unnameable type rather than an unknown one.
    nodeType: node.type || '<unknown>',
    ruleName: arm.ruleName,
    ...(location ? { location } : {}),
  };
}

/**
 * Append `arm`'s diagnostic for `node`, or nothing when this instance has no
 * such arm: it never declared that name, so it must not report it.
 */
export function reportArm(
  into: Diagnostic[],
  arm: RuleArm | undefined,
  node: RawNode,
  message: string
): void {
  if (!arm) return;
  into.push(armDiagnostic(arm, node, message));
}
