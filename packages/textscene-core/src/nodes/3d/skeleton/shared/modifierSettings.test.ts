import { describe, expect, it } from 'vitest';
import {
  applyModifierWrites,
  nodePathLeaf,
  quaternionLeaf,
  readModifierSettings,
  stringLeaf,
} from './modifierSettings';
import {
  LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS,
  TWO_BONE_IK_3D_SETTINGS,
} from '../../../../godot/classdb/skeletonModifierFamilies.js';

describe('stringLeaf', () => {
  it('decodes a quoted name', () => {
    expect(stringLeaf('"arm"')).toBe('arm');
  });

  it('returns an empty name for malformed input', () => {
    expect(stringLeaf('"unfinished')).toBe('');
  });

  it('converts a number to a bone name', () => {
    expect(stringLeaf('42')).toBe('42');
  });
});

describe('quaternionLeaf', () => {
  const HALF_TURN = { x: 0, y: 1, z: 0, w: 0 };

  it('reads the four stored floats', () => {
    expect(quaternionLeaf('Quaternion(0.5, -0.5, 0.25, 1)', HALF_TURN)).toEqual({
      x: 0.5,
      y: -0.5,
      z: 0.25,
      w: 1,
    });
  });

  it.each([undefined, 'Quaternion('])('keeps the fallback for %j, which stores no value', (raw) => {
    expect(quaternionLeaf(raw, HALF_TURN)).toBe(HALF_TURN);
  });

  it.each(['"text"', 'Vector3(1, 2, 3)'])(
    'is the identity for %j, which casts to no turn (error case)',
    (raw) => {
      expect(quaternionLeaf(raw, HALF_TURN)).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    }
  );

  it('turns a Basis into its rotation, as the file Variant cast does (edge case)', () => {
    const { x, y, z, w } = quaternionLeaf('Basis(0, 0, 1, 0, 1, 0, -1, 0, 0)', HALF_TURN);
    expect([x, y, z, w].map((value) => Number(value.toFixed(4)))).toEqual([0, 0.7071, 0, 0.7071]);
  });
});

describe('nodePathLeaf', () => {
  it('reads a NodePath constructor', () => {
    expect(nodePathLeaf('NodePath("../Target")', '')).toBe('../Target');
  });

  it('preserves the previous path for malformed input', () => {
    expect(nodePathLeaf('NodePath(', 'old')).toBe('old');
  });

  it('clears the previous path on a valid non-path Variant', () => {
    expect(nodePathLeaf('42', 'old')).toBe('');
  });
});

describe('readModifierSettings', () => {
  const read = (properties: Record<string, string>) =>
    readModifierSettings(TWO_BONE_IK_3D_SETTINGS, properties, () => ({ name: '' }), {
      name: (setting, value) => {
        setting.name = stringLeaf(value);
      },
    });

  it('applies aliases to the same slot in file order', () => {
    expect(
      read({ setting_count: '1', 'settings/0/name': '"first"', 'settings/00/name': '"second"' })
    ).toEqual([{ name: 'second' }]);
  });

  it('rejects a count beyond the allocation limit', () => {
    expect(read({ setting_count: '10001' })).toEqual([]);
  });

  it('ignores a write before slot creation', () => {
    expect(read({ 'settings/0/name': '"early"', setting_count: '1' })).toEqual([{ name: '' }]);
  });
});

describe('applyModifierWrites', () => {
  function read(properties: Record<string, string>) {
    let count = 0;
    const chain = { root: '' };
    applyModifierWrites(
      LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS,
      properties,
      {
        root_bone: (target: typeof chain, value) => {
          target.root = value;
        },
      },
      (raw) => {
        count = Number(raw);
      },
      (index) => (index >= 0 && index < count ? chain : undefined)
    );
    return chain.root;
  }

  it('writes a declared chain leaf', () => {
    expect(read({ chain_count: '1', 'chains/0/root_bone': '3' })).toBe('3');
  });

  it('skips a leaf without a setter', () => {
    expect(read({ chain_count: '1', 'chains/0/unknown': '3' })).toBe('');
  });

  it('rejects a write before chain creation', () => {
    expect(read({ 'chains/0/root_bone': '3', chain_count: '1' })).toBe('');
  });

  it('rejects a write outside the declared count', () => {
    expect(read({ chain_count: '1', 'chains/1/root_bone': '3' })).toBe('');
  });
});
