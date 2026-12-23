import { ruleInt } from '../../../../godot/variant/intSlots.js';
import type { RawNode } from '../../../../parser/types.js';

/** Null for 0, the frame that the node holds anyway, and for a negative one, which the validator reports. */
export function writtenFrame({ rawProperties }: RawNode): number | null {
  const frame = ruleInt(rawProperties.frame);
  return frame !== null && frame > 0 ? frame : null;
}
