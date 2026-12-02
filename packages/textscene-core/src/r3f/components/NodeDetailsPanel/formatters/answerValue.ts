import type { SceneValue } from '../../../renderer.js';
import { strToVar } from '../../../../godot/variant/strToVar.js';
import { variantValueOfPrimitive } from '../../../../godot/variant/primitiveValue.js';
import type { VariantValue } from '../../../../godot/variant/variantValue.js';

/** The Godot value `get` or `call` answered. A Variant answer reads back from its `var_to_str` text. */
export function valueOfAnswer(value: SceneValue): VariantValue {
  return typeof value === 'object'
    ? strToVar(value.text, { stream: 'string' })
    : variantValueOfPrimitive(value);
}
