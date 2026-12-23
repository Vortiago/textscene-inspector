/**
 * The shared **Range advisory** combinator: a warning, never an error, when one
 * numeric property leaves a plausible band. It owns presence, parse, NaN guard and
 * direction, so each rule is a table of thresholds that reports through one
 * warning **Rule arm** (GLOSSARY.md, "Range advisory").
 */

import { scalarSlotValue } from '../godot/variant/variantBool.js';
import { storedFloat, type FloatWidth } from '../godot/variant/floatWidth.js';
import { propertyFloatWidth } from '../godot/classdb/propertyFloatWidth.js';
import type { Diagnostic } from './types.js';
import { reportArm, type RuleArm } from './ruleArms.js';
import type { RawNode } from '../parser/types.js';

/** The rule arm a table reports through. ADR-0032 grounds a hint in the warning tier. */
export type WarningArm = RuleArm & { readonly severity: 'warning' };

interface ThresholdBase {
  /** Build the warning message from the parsed numeric value. */
  message: (value: number) => string;
  /**
   * `file:line` of the `ADD_PROPERTY`'s `PROPERTY_HINT_RANGE`, since ADR-0032
   * grounds a warning in the inspector hint. `rangeAdvisoryGrounding.test.ts`
   * checks it, as `boundGrounding` checks a validator bound. Class-reference
   * prose is advice to a designer, not a citation.
   */
  cite: string;
}

/** Warn when the parsed value is strictly greater than `over`. */
type OverThreshold = ThresholdBase & { over: number };

/**
 * Warn when the parsed value is strictly less than `under`. An optional `floor`
 * suppresses the warning at or below that value, such as a "very small angle"
 * advisory that ignores a non-positive angle: `{ under: 1, floor: 0 }`.
 */
type UnderThreshold = ThresholdBase & { under: number; floor?: number };

/** One threshold of a property's range advisory: a too-high or too-low bound. */
export type RangeThreshold = OverThreshold | UnderThreshold;

/** Per-property thresholds: `{ property: [threshold, ...] }`. One per direction. */
export type RangeAdvisoryTable = Record<string, RangeThreshold[]>;

function isTripped(threshold: RangeThreshold, value: number, width: FloatWidth): boolean {
  const stored = storedFloat(value, width);
  if ('over' in threshold) return stored > storedFloat(threshold.over, width);
  const { under, floor } = threshold;
  return stored < storedFloat(under, width) && (floor === undefined || stored > storedFloat(floor, width));
}

/**
 * Report a **Diagnostic** through `arm` for every threshold the node's
 * properties trip. Skips absent or non-numeric properties silently.
 */
export function rangeAdvisories(node: RawNode, table: RangeAdvisoryTable, arm: WarningArm): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const [property, thresholds] of Object.entries(table)) {
    const raw = node.rawProperties[property];
    if (raw === undefined) continue;
    // `scalarSlotValue`, not `parseFloat`: `inf` is above every bound, and `nan` trips none.
    const value = scalarSlotValue(raw);
    if (value === null) continue;

    const width = propertyFloatWidth(node.type, property);
    for (const threshold of thresholds) {
      if (isTripped(threshold, value, width)) reportArm(diagnostics, arm, node, threshold.message(value));
    }
  }
  return diagnostics;
}
