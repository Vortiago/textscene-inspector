import { describe, expect, it } from 'vitest';

import { fontConfigText } from './fonts.mjs';

describe('fontConfigText', () => {
  it('adds the font folder to the system fonts', () => {
    const text = fontConfigText('/work/.tmp/capture-fonts');
    expect(text).toContain('<include ignore_missing="yes">/etc/fonts/fonts.conf</include>');
    expect(text).toContain('<dir>/work/.tmp/capture-fonts</dir>');
  });

  it('keeps its cache beside the fonts, so a capture writes nothing outside the checkout', () => {
    expect(fontConfigText('/f')).toContain('<cachedir>/f/cache</cachedir>');
  });
});
