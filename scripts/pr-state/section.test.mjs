import { expect, it } from 'vitest';
import { section } from './section.mjs';

it('lists each entry below a title with their count', () => {
  expect(section('Baselines', ['added `a`', 'removed `b`'])).toBe(
    '## Baselines (2)\n\n- added `a`\n- removed `b`\n'
  );
});

it('says None for no entry, so the section reads as checked', () => {
  expect(section('Baselines', [])).toBe('## Baselines (0)\n\nNone.\n');
});
