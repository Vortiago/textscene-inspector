import { describe, expect, it } from 'vitest';
import { nodePathLeaf, readModifierSettings, stringLeaf } from './modifierSettings';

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
    readModifierSettings('Modifier', properties, () => ({ name: '' }), {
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
