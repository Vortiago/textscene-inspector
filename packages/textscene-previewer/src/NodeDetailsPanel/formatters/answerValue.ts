import type { SceneValue } from '@textscene/renderer';
import { strToVar, variantValueOfPrimitive, type VariantValue } from '@textscene/core/godot';

/** The Godot value `get` or `call` answered. A Variant answer reads back from its `var_to_str` text. */
export function valueOfAnswer(value: SceneValue): VariantValue {
  return typeof value === 'object'
    ? strToVar(value.text, { stream: 'string' })
    : variantValueOfPrimitive(value);
}
