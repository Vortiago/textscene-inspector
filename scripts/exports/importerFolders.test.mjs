import { describe, expect, it } from 'vitest';
import { importerFolders } from './importerFolders.mjs';

const UTIL = 'export function mix(a, b) {\n  return a + b;\n}\n';

function foldersOf(files, entries = new Map()) {
  return [...importerFolders(new Map(Object.entries(files)), entries)('lib/util.ts', 'mix')].sort();
}

describe('importerFolders', () => {
  it('names the folder of each file that imports the export', () => {
    const files = {
      'lib/util.ts': UTIL,
      'lib/near.ts': "import { mix } from './util';\n",
      'draw/paint.ts': "import { mix } from '../lib/util.js';\n",
    };
    expect(foldersOf(files)).toEqual(['draw', 'lib']);
  });

  it('follows a barrel that forwards the export', () => {
    const files = {
      'lib/util.ts': UTIL,
      'lib/index.ts': "export { mix } from './util';\n",
      'draw/paint.ts': "import { mix } from '../lib';\n",
    };
    expect(foldersOf(files)).toEqual(['draw']);
  });

  it('follows a package specifier to its entry file', () => {
    const files = {
      'lib/util.ts': UTIL,
      'lib/index.ts': "export * from './util';\n",
      'app/main.ts': "import { mix } from '@scope/lib';\n",
    };
    expect(foldersOf(files, new Map([['@scope/lib', 'lib/index.ts']]))).toEqual(['app']);
  });

  it('names no folder for an export nothing imports', () => {
    const files = { 'lib/util.ts': UTIL, 'draw/paint.ts': "import { other } from '../lib/util';\n" };
    expect(foldersOf(files)).toEqual([]);
  });
});
