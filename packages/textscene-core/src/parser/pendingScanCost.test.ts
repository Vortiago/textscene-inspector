import { describe, expect, it, vi } from 'vitest';
import * as utils from './utils.js';
import { TscnParser } from './TscnParser';

const scanned = vi.hoisted(() => ({ chars: 0 }));

vi.mock('./utils.js', async (importOriginal) => {
  const real = await importOriginal<typeof utils>();
  return {
    ...real,
    scanValueChunk: (chunk: string, state: utils.ValueScanState) => {
      scanned.chars += chunk.length;
      return real.scanValueChunk(chunk, state);
    },
  };
});

describe('the scan of a value over several lines', () => {
  it('reads each character of a line full of `[` a bounded number of times', () => {
    const line = 'a['.repeat(2_000);
    const text = `[gd_scene format=3]\n\n[node name="Root" type="Node"]\nmetadata/a = "start\n${line}\nend"\n`;
    scanned.chars = 0;
    new TscnParser().parse(text);
    expect(scanned.chars).toBeLessThan(3 * text.length);
  });
});
