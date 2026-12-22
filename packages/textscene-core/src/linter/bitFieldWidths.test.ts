import { describe, expect, it } from 'vitest';
import { validatorRegistry } from './ValidatorRegistry.js';
import './index.js'; // side-effect: every slice registers its validators

const check = (nodeType: string, key: string, value: string) =>
  validatorRegistry.findValidator(nodeType, key)!(key, value, 1);

/** Each property whose setter takes a `BitField<T>` of a 32-bit enum, as ClassDB 4.6.3 lists them. */
const BIT_FIELD_SLOTS = [
  ['BaseButton', 'button_mask'],
  ['Button', 'autowrap_trim_flags'],
  ['Control', 'size_flags_horizontal'],
  ['Control', 'size_flags_vertical'],
  ['EditorDock', 'available_layouts'],
  ['FontFile', 'font_style'],
  ['InputEventMouse', 'button_mask'],
  ['Label', 'autowrap_trim_flags'],
  ['Label', 'justification_flags'],
  ['Label3D', 'autowrap_trim_flags'],
  ['Label3D', 'justification_flags'],
  ['NavigationAgent2D', 'path_metadata_flags'],
  ['NavigationAgent3D', 'path_metadata_flags'],
  ['Node', 'process_thread_messages'],
  ['RetargetModifier3D', 'enable'],
  ['RichTextLabel', 'autowrap_trim_flags'],
  ['RichTextLabel', 'justification_flags'],
  ['TextMesh', 'justification_flags'],
  ['XRBodyModifier3D', 'body_update'],
] as const;

/** Godot casts these to `int` (copy_transform_modifier_3d.cpp:42-46, tree.h:933, material.h:847). */
const INT_FLAG_SLOTS = [
  ['CopyTransformModifier3D', 'settings/0/copy'],
  ['CopyTransformModifier3D', 'settings/0/axes'],
  ['CopyTransformModifier3D', 'settings/0/invert'],
  ['Tree', 'drop_mode_flags'],
  ['StandardMaterial3D', 'stencil_flags'],
] as const;

/** Each past the 32 bits both kinds of slot keep, the last three past what a double states. */
const GROWING_LITERALS = [
  '4294967296',
  '9007199254740991',
  '9007199254740993',
  '9223372036854775807',
  '-9223372036854775808',
];

describe('a value that Godot cuts to 32 bits', () => {
  it.each([...BIT_FIELD_SLOTS, ...INT_FLAG_SLOTS])('stays an error in %s.%s as it grows', (nodeType, key) => {
    for (const literal of GROWING_LITERALS) expect(check(nodeType, key, literal)).toBeAtTier('error');
  });
});

describe('a BitField slot keeps 32 bits (variant.h:501)', () => {
  it.each(BIT_FIELD_SLOTS)('errors on 4294967297 in %s.%s, which stores 1', (nodeType, key) => {
    expect(check(nodeType, key, '4294967297')).toBeAtTier('error');
  });

  it.each(BIT_FIELD_SLOTS)('reads 4294967295.0 in %s.%s, which stores every bit', (nodeType, key) => {
    expect(check(nodeType, key, '4294967295.0')?.message ?? '').not.toContain('cannot be stored');
  });
});

describe('a flags slot that Godot casts to int keeps int32', () => {
  it.each(INT_FLAG_SLOTS)('errors on 4294967297 in %s.%s, which stores 1', (nodeType, key) => {
    expect(check(nodeType, key, '4294967297')).toBeAtTier('error');
  });

  it.each(INT_FLAG_SLOTS)('errors on 4294967295.0 in %s.%s, which stores -2147483648', (nodeType, key) => {
    expect(check(nodeType, key, '4294967295.0')?.message).toContain('cannot be stored');
  });
});
