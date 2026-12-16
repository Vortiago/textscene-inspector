import { describe, expect, it } from 'vitest';
import { untestedExports } from './untestedExports.mjs';

const tests = (text) => [{ path: 'src/paint.test.ts', text }];

describe('untestedExports', () => {
  it('passes an export a sibling test imports by name', () => {
    const found = untestedExports('src/paint.ts', ['paint'], tests("import { paint } from './paint';\n"));
    expect(found).toEqual([]);
  });

  it('fails an export with no sibling test', () => {
    expect(untestedExports('src/paint.ts', ['paint'], [])).toEqual(['paint']);
  });

  it('fails an export the sibling test does not import', () => {
    const found = untestedExports(
      'src/paint.ts',
      ['paint', 'mix'],
      tests("import { paint } from './paint';\n")
    );
    expect(found).toEqual(['mix']);
  });

  it('passes an export a namespace import reads', () => {
    const text = "import * as paints from './paint.js';\nit('mixes', () => paints.mix());\n";
    expect(untestedExports('src/paint.ts', ['mix'], tests(text))).toEqual([]);
  });

  it('passes a default export a default import names', () => {
    expect(untestedExports('src/paint.ts', ['default'], tests("import Paint from './paint';\n"))).toEqual([]);
  });

  it('passes an export a dynamic import destructures', () => {
    const text = "const { mix } = await import('./paint');\n";
    expect(untestedExports('src/paint.ts', ['mix'], tests(text))).toEqual([]);
  });

  it('passes an export read through the module a dynamic import binds to one name', () => {
    const text = "const fresh = await import('./paint');\nit('mixes', () => fresh.mix());\n";
    expect(untestedExports('src/paint.ts', ['mix'], tests(text))).toEqual([]);
  });

  it('fails an export a sibling test imports from another module of the same name', () => {
    const text = "import { mix } from '../other/paint';\n";
    expect(untestedExports('src/paint.ts', ['mix'], tests(text))).toEqual(['mix']);
  });
});
