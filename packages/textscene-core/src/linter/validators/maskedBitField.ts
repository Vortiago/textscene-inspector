import { propertyError } from './propertyError.js';
import { accepts } from './v.js';
import type { PropertyValidator } from '../ValidatorRegistry.js';
import type { Severity } from '../types.js';
import { markIntSlot, storedNotWritten, unrepresentableInt } from './intSlot.js';
import { readIntSlot } from '../../godot/variant/intSlots.js';
import type { IntWidth } from '../../godot/variant/intWidth.js';
import { formatCode, valueCode } from './v/codes.js';

/** A `BitField<T>` holds 64 bits, but the write goes through its 32-bit enum (variant.h:501). */
type FlagsWidth = Extract<IntWidth, 'int32' | 'uint32'>;

const BIT_FIELD_WIDTH: FlagsWidth = 'uint32';

const bitsOutside = (num: number, bits: number): number => (num & ~bits) >>> 0;
const bitsInside = (num: number, bits: number): number => (num & bits) >>> 0;

/** `LABEL (bit) | LABEL (bit)` for whichever of `labels` appear in `bits`. */
function describeBits(labels: Record<number, string>, bits: number): string {
  return Object.entries(labels)
    .filter(([bit]) => bitsInside(Number(bit), bits) !== 0)
    .map(([bit, label]) => `${label} (${bit})`)
    .join(' | ');
}

/** One bit set a value has to lie inside, and what it means when it does not. */
interface BitFieldArm {
  /** The OR of every bit this arm permits. */
  bits: number;
  severity: Severity;
  /** The diagnostic, given the value Godot reads from the literal and the literal. */
  message: (num: number, written: string) => string;
}

/**
 * The body both combinators below share: read the INT, refuse what the slot
 * cannot hold, then test each arm in turn.
 *
 * @param opts.arms - tested in order, so the setter's own tier reports before the
 *   narrower one the inspector's flag list states. The widest set comes first
 *   and is the one `accepts` names, since it is every bit the slot carries.
 */
function bitField(
  name: string,
  opts: {
    labels: Record<number, string>;
    arms: readonly [BitFieldArm, ...BitFieldArm[]];
    grounding: { kind: 'enforced' | 'hinted'; cite: string };
    width: FlagsWidth;
  }
): PropertyValidator {
  const validator = accepts(
    (key, value, line) => {
      // Not `IS_VALID_INT_RE`: an INT slot also takes `3.0` and `2e1`.
      const read = readIntSlot(value, undefined, opts.width);
      const num = read.stored;
      if (num === null) {
        return propertyError(
          key,
          line,
          `Property '${name}' must be an integer, got: "${value}"`,
          formatCode(name)
        );
      }
      // A non-finite reads but does not fit, and every bit test below is false
      // for NaN.
      const refused = unrepresentableInt(name, key, value, line, valueCode(name), num, opts.width);
      if (refused) return refused;
      for (const arm of opts.arms) {
        if (bitsOutside(num, arm.bits) !== 0) {
          return propertyError(key, line, arm.message(num, value.trim()), valueCode(name), arm.severity);
        }
      }
      // Last, after every arm: a value that is both stored differently and
      // outside the mask has the arm's diagnostic, and that outranks this one.
      return storedNotWritten(name, key, value, line, valueCode(name), read);
    },
    `bit mask of ${describeBits(opts.labels, opts.arms[0].bits)}`
  );

  validator.grounding = opts.grounding;
  // An INT slot: a bit field refuses a literal the tokenizer reads.
  return markIntSlot(validator, opts.width);
}

interface MaskedBitFieldOptions {
  /**
   * `file:line` of the setter that applies the mask. Pass a literal, not a
   * variable, so `rangeAdvisoryGrounding`'s scrape can see it.
   */
  enforced: string;
  /**
   * Bit value to constant name, for the generated sheet's Accepts column, such
   * as `{ 32: 'BREAK_TRIM_INDENT' }`.
   */
  labels: Record<number, string>;
  /**
   * The subset the property's `PROPERTY_HINT_FLAGS` enumerates, when narrower
   * than the mask: `autowrap_trim_flags` hints 192 and keeps 224, so bit 32
   * warns as unreachable from the inspector. Cite it in the call site's comment.
   */
  hintedBits?: number;
}

/**
 * @param mask - the OR of every bit the setter keeps. Written as a literal sum
 *   of the engine's constants at the call site, never as a magic number.
 */
export function maskedBitField(name: string, mask: number, opts: MaskedBitFieldOptions): PropertyValidator {
  const describe = (bits: number): string => describeBits(opts.labels, bits);
  const allNames = describe(mask);
  const { hintedBits } = opts;

  const maskArm: BitFieldArm = {
    bits: mask,
    severity: 'error',
    message: (num, written) =>
      `Property '${name}' accepts only the bits ${allNames}; ${written} sets bits outside the mask, which Godot drops on assignment (Godot stores ${bitsInside(num, mask)})`,
  };
  const arms: [BitFieldArm, ...BitFieldArm[]] = [maskArm];
  if (hintedBits !== undefined) {
    arms.push({
      bits: hintedBits,
      severity: 'warning',
      message: (num) =>
        `Property '${name}' sets ${describe(bitsOutside(num, hintedBits))}, which the engine keeps but the inspector's flag list does not offer (it lists only ${describe(hintedBits)})`,
    });
  }

  return bitField(name, {
    labels: opts.labels,
    arms,
    // The error branch is the stronger claim, so it carries the tag; a narrower
    // `hintedBits` cites its ADD_PROPERTY in the comment at the call site.
    grounding: { kind: 'enforced', cite: opts.enforced },
    width: BIT_FIELD_WIDTH,
  });
}

interface HintedBitFieldOptions {
  /** `file:line` of the `ADD_PROPERTY` whose PROPERTY_HINT_FLAGS lists the bits. */
  hinted: string;
  /** Bit value to constant name, for the message and the sheet's Accepts column. */
  labels: Record<number, string>;
  /** Given where the setter takes an `int` in place of a `BitField<T>`. */
  width?: FlagsWidth;
}

/**
 * A `BitField` whose setter keeps every bit, where only the inspector's flag
 * list is narrower: `maskedBitField`'s warning arm alone. The hinted set can be
 * sparse: `Label.justification_flags` offers {1, 2, 8, 32, 64, 128} (`label.cpp:1437`),
 * though 4 and 16 exist and load (`servers/text/text_server.h:78-88`).
 */
export function hintedBitField(name: string, opts: HintedBitFieldOptions): PropertyValidator {
  const hintedBits = Object.keys(opts.labels).reduce((bits, bit) => bits | Number(bit), 0);
  const allNames = describeBits(opts.labels, hintedBits);

  return bitField(name, {
    labels: opts.labels,
    arms: [
      {
        bits: hintedBits,
        severity: 'warning',
        message: () =>
          `Property '${name}' sets a bit the inspector's flag list does not offer; it lists only ${allNames}. Godot keeps the value, so this loads and runs, but the value is unreachable from the editor`,
      },
    ],
    grounding: { kind: 'hinted', cite: opts.hinted },
    width: opts.width ?? BIT_FIELD_WIDTH,
  });
}
