import { describe, expect, it } from 'vitest';

import { sha256 } from '../../../godot-templates/templateDownload.mjs';
import { checkedFont, fontConfigText } from './fonts.mjs';

describe('fontConfigText', () => {
  it('adds the font folder to the system fonts', () => {
    const text = fontConfigText('/work/.tmp/capture-fonts');
    expect(text).toContain('<include ignore_missing="yes">/etc/fonts/fonts.conf</include>');
    expect(text).toContain('<dir>/work/.tmp/capture-fonts</dir>');
  });

  it('keeps its cache beside the fonts, so a capture writes nothing outside the checkout', () => {
    expect(fontConfigText('/f')).toContain('<cachedir>/f/cache</cachedir>');
  });

  it('escapes a checkout path that holds XML markup', () => {
    const text = fontConfigText('/home/me/R&D/<x>');
    expect(text).toContain('<dir>/home/me/R&amp;D/&lt;x&gt;</dir>');
    expect(text).not.toContain('R&D');
  });
});

describe('checkedFont', () => {
  const bytes = Buffer.from('font bytes');

  it('returns bytes that match the pinned sum', () => {
    expect(checkedFont(bytes, { url: 'u', sha256: sha256(bytes) })).toBe(bytes);
  });

  it('refuses bytes that do not, naming both sums', () => {
    expect(() => checkedFont(bytes, { url: 'https://x/f.ttf', sha256: 'abc' })).toThrow(
      `https://x/f.ttf: expected sha256 abc, got ${sha256(bytes)}`
    );
  });

  it('refuses empty bytes', () => {
    expect(() => checkedFont(Buffer.alloc(0), { url: 'u', sha256: sha256(bytes) })).toThrow(
      /expected sha256/
    );
  });
});
