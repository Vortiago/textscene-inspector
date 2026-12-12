import { afterEach, describe, expect, it, vi } from 'vitest';
import { allocationReport } from './heapProfile.mjs';

const URL = 'https://preview.example/assets/index.js';
const PAGE = 'https://preview.example/?fixture=unit.tscn';

function site(bytes, functionName, children = [], url = URL) {
  return { selfSize: bytes, callFrame: { functionName, url, lineNumber: 0, columnNumber: 12 }, children };
}

afterEach(() => vi.unstubAllGlobals());

describe('allocationReport', () => {
  it('groups a function under different callers without charging callees to their parents', async () => {
    const head = site(10, 'render', [site(20, 'pack'), site(0, 'draw', [site(30, 'pack')])]);
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    const report = await allocationReport({ head, samples: [{}, {}, {}] }, 5, PAGE);

    expect(report).toEqual({
      samples: 3,
      bytes: 60,
      bytesPerFrame: 12,
      sites: [
        { name: 'pack', source: 'index.js:1:13', bytes: 50, bytesPerFrame: 10 },
        { name: 'render', source: 'index.js:1:13', bytes: 10, bytesPerFrame: 2 },
      ],
    });
  });

  it('converts zero-based DevTools positions to the panel source labels', async () => {
    const map = { sources: ['../../src/lights.ts'], names: ['renderLights'], mappings: 'YAIEA' };
    const fetchMap = vi.fn(async () => new Response(JSON.stringify(map)));
    vi.stubGlobal('fetch', fetchMap);
    const head = site(24, 'a', [site(6, 'a')]);
    const report = await allocationReport({ head, samples: [{}] }, 1, PAGE);

    expect(fetchMap).toHaveBeenCalledExactlyOnceWith(URL + '.map');
    expect(report.sites).toEqual([
      { name: 'renderLights', source: 'src/lights.ts:5', bytes: 30, bytesPerFrame: 30 },
    ]);
  });

  it('never fetches foreign maps or treats native work as a script', async () => {
    const fetchMap = vi.fn();
    vi.stubGlobal('fetch', fetchMap);
    const foreign = site(4, 'outside', [], 'https://other.example/b.js');
    const head = site(8, 'native', [foreign], '');
    const report = await allocationReport({ head, samples: [{}] }, 1, PAGE);

    expect(fetchMap).not.toHaveBeenCalled();
    expect(report.sites.map((row) => row.source)).toEqual(['browser', 'b.js:1:13']);
  });
});
