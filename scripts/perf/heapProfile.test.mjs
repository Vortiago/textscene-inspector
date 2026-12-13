import { afterEach, describe, expect, it, vi } from 'vitest';
import { allocationReport, allocationRows, allocationSites } from './heapProfile.mjs';

const SCRIPT = 'https://preview.example/assets/index.js';
const PAGE = 'https://preview.example/?fixture=unit.tscn';

function site(bytes, functionName, children = [], url = SCRIPT) {
  return { selfSize: bytes, callFrame: { functionName, url, lineNumber: 0, columnNumber: 12 }, children };
}

afterEach(() => vi.unstubAllGlobals());

describe('allocationSites', () => {
  it('keeps allocating children of parents that allocate nothing', () => {
    const leaf = site(10, 'leaf');
    expect(allocationSites({ head: site(0, 'root', [leaf]) })).toEqual([
      { callFrame: leaf.callFrame, bytes: 10 },
    ]);
  });

  it('returns no sites when there are no allocations', () => {
    expect(allocationSites({ head: site(0, 'root') })).toEqual([]);
  });
});

describe('allocationRows', () => {
  it('groups self bytes across callers of the same function', () => {
    const head = site(10, 'render', [site(20, 'pack'), site(0, 'draw', [site(30, 'pack')])]);
    const label = ({ functionName }) => ({ name: functionName, source: 'index.js:1:13' });
    const report = allocationRows(allocationSites({ head }), label, 5);

    expect(report).toEqual({
      bytes: 60,
      bytesPerFrame: 12,
      sites: [
        { name: 'pack', source: 'index.js:1:13', bytes: 50, bytesPerFrame: 10 },
        { name: 'render', source: 'index.js:1:13', bytes: 10, bytesPerFrame: 2 },
      ],
    });
  });

  it('keeps functions with equal names in different files separate', () => {
    const head = site(10, 'draw', [site(5, 'draw', [], 'b.js')]);
    const label = ({ functionName, url }) => ({ name: functionName, source: url });
    const report = allocationRows(allocationSites({ head }), label, 5);

    expect(report.sites.map((row) => row.source)).toEqual([SCRIPT, 'b.js']);
  });
});

describe('allocationReport', () => {
  it('converts zero-based DevTools positions to the panel source labels', async () => {
    const map = { sources: ['../../src/lights.ts'], names: ['renderLights'], mappings: 'YAIEA' };
    const fetchMap = vi.fn(async () => new Response(JSON.stringify(map)));
    vi.stubGlobal('fetch', fetchMap);
    const head = site(24, 'a', [site(6, 'a')]);
    const report = await allocationReport({ head, samples: [{}] }, 1, PAGE);

    expect(fetchMap).toHaveBeenCalledExactlyOnceWith(SCRIPT + '.map');
    expect(report.sites).toEqual([
      { name: 'renderLights', source: 'src/lights.ts:5', bytes: 30, bytesPerFrame: 30 },
    ]);
  });

  it('never fetches foreign maps', async () => {
    const fetchMap = vi.fn();
    vi.stubGlobal('fetch', fetchMap);
    const foreign = site(4, 'outside', [], 'https://other.example/b.js');
    await allocationReport({ head: foreign, samples: [{}] }, 1, PAGE);

    expect(fetchMap).not.toHaveBeenCalled();
  });

  it('labels native work as browser work', async () => {
    const head = site(8, 'native', [], '');
    const report = await allocationReport({ head, samples: [{}] }, 1, PAGE);
    expect(report.sites[0].source).toBe('browser');
  });
});
