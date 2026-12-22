import { describe, expect, it } from 'vitest';
import { findClassProperty } from '../godot/classdb/classProperty.js';
import { propertyIntWidth } from '../godot/classdb/propertyIntWidth.js';
import { VARIANT_TYPE } from '../godot/variant/variantType.js';
import { everyValidator } from './testing/registryPopulation.js';
import { validatorRegistry } from './ValidatorRegistry.js';
import './index.js'; // side-effect: every slice registers its validators

const check = (nodeType: string, key: string, value: string) =>
  validatorRegistry.findValidator(nodeType, key)!(key, value, 1);

/** Its setter takes an enum, which keeps the low 32 bits as a BitField does (variant.h:499). */
const ENUM_FLAGS = 'VisualShaderNodeParticleEmit.flags';

/** ClassDB lists no key of a dispatcher's leaf. A packed array's validator declares its element's width. */
const slots = everyValidator((v) => v.intSlot !== undefined, { atLeast: 2000 }).filter(
  ({ nodeType, key, depth, label }) =>
    depth === 0 && label !== ENUM_FLAGS && findClassProperty(nodeType, key)?.type === VARIANT_TYPE.INT
);

describe('an int slot is read at the width its setter takes', () => {
  it('has slots of each width to ask about', () => {
    const count = (width: string) =>
      slots.filter(({ nodeType, key }) => propertyIntWidth(nodeType, key) === width).length;
    expect(count('int32')).toBeGreaterThan(500);
    expect(count('uint32')).toBeGreaterThan(60);
    expect(count('int64')).toBeGreaterThan(8);
  });

  it('declares the width that --dump-extension-api states', () => {
    const wrong = slots
      .filter(({ nodeType, key, validator }) => validator.intSlot!.width !== propertyIntWidth(nodeType, key))
      .map(({ label, validator }) => `${label} reads ${validator.intSlot!.width}`);
    expect(wrong).toEqual([]);
  });
});

// Godot 4.6.3 stores each accepted literal as written, and cuts each refused one to 32 bits.
describe('a derived int slot', () => {
  it.each([
    ['GLTFBufferView', 'byte_length'],
    ['GLTFAccessor', 'count'],
    ['InputEventKey', 'window_id'],
    ['OpenXRHapticVibration', 'duration'],
  ])('keeps 64 bits in %s.%s', (type, key) => {
    expect(check(type, key, '4294967296')).toBeNull();
    expect(check(type, key, '5000000000.0')).toBeNull();
  });

  it.each([
    ['InputEventMouseButton', 'button_mask'],
    ['MultiplayerSpawner', 'spawn_limit'],
    ['OpenXRCompositionLayerCylinder', 'fallback_segments'],
  ])('keeps 32 bits of either sign in %s.%s', (type, key) => {
    expect(check(type, key, '4294967295.0')).not.toBeAtTier('error');
    expect(check(type, key, '4294967297')).toBeAtTier('error');
  });

  it('keeps int32 for a char32_t setter, which converts a float through int', () => {
    expect(check('InputEventKey', 'unicode', '4294967295.0')).toBeAtTier('error');
  });
});
