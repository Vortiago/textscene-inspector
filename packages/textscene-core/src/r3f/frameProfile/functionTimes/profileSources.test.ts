import { afterEach, describe, expect, it, vi } from 'vitest';
import { profileFrameLabel, readSourceMaps } from './profileSources';

const PAGE = new URL('https://preview.example/?fixture=sample.tscn');
const SCRIPT = 'https://preview.example/assets/view.js';
const MAP = {
  sources: ['../../../packages/textscene-core/src/update.ts'],
  names: ['update'],
  mappings: 'AAAAA',
};

afterEach(() => vi.unstubAllGlobals());

describe('readSourceMaps', () => {
  it('skips a relative script in a process without a page location', async () => {
    vi.stubGlobal('location', undefined);
    expect((await readSourceMaps(['assets/index.js'])).size).toBe(0);
  });

  it('ignores invalid script URLs', async () => {
    expect((await readSourceMaps(['https://['], PAGE)).size).toBe(0);
  });

  it('resolves a script relative to the profiled page', async () => {
    const fetchMap = vi.fn(async () => new Response(JSON.stringify(MAP)));
    vi.stubGlobal('fetch', fetchMap);

    const maps = await readSourceMaps(['assets/view.js'], PAGE);

    expect(fetchMap).toHaveBeenCalledExactlyOnceWith(SCRIPT + '.map');
    expect(maps.get('assets/view.js')).toEqual(MAP);
  });

  it('omits a missing source map', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('Failed to fetch');
    });
    expect((await readSourceMaps([SCRIPT], PAGE)).size).toBe(0);
  });

  it('skips an unrelated site even if the host path has the same name', async () => {
    const fetchMap = vi.fn();
    vi.stubGlobal('fetch', fetchMap);
    await readSourceMaps(['https://other.example/assets/view.js'], PAGE);
    expect(fetchMap).not.toHaveBeenCalled();
  });
});

describe('profileFrameLabel', () => {
  const frame = { name: 'a', resourceId: 0, line: 1, column: 1 };

  it('uses the original file and function', () => {
    expect(profileFrameLabel(frame, [SCRIPT], new Map([[SCRIPT, MAP]]))).toEqual({
      name: 'update',
      source: 'core/src/update.ts:1',
    });
  });

  it('keeps the minified name and location when a mapping is missing', () => {
    expect(profileFrameLabel(frame, [SCRIPT], new Map())).toEqual({
      name: 'a',
      source: 'view.js:1:1',
    });
  });

  it('labels a browser function without a script', () => {
    expect(profileFrameLabel({ name: 'draw' }, [], new Map())).toEqual({ name: 'draw', source: 'browser' });
  });
});
