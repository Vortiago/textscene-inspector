import { describe, expect, it } from 'vitest';
import { responsivenessOptions } from './responsiveness.mjs';

describe('responsivenessOptions', () => {
  it('passes each --param to the page URL as a key and value', () => {
    const { params } = responsivenessOptions(['scene.tscn', '--param', 'mode=3D', '--param', 'a=b=c']);
    expect(params).toEqual({ mode: '3D', a: 'b=c' });
  });

  it('refuses fewer than one run', () => {
    expect(() => responsivenessOptions(['scene.tscn', '--runs', '0'])).toThrow(
      'expected --runs of at least 1, got 0'
    );
  });
});
