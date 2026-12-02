import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileBytes } from './fileBytes';

function fileHolding(bytes: number[]): string {
  const path = join(mkdtempSync(join(tmpdir(), 'file-bytes-')), 'file.bin');
  writeFileSync(path, Uint8Array.from(bytes));
  return path;
}

describe('fileBytes', () => {
  it('reads the file as its bytes', () => {
    expect([...new Uint8Array(fileBytes(fileHolding([1, 2, 3])))]).toEqual([1, 2, 3]);
  });

  it('gives a buffer of exactly the file, not a pooled one (edge case)', () => {
    expect(fileBytes(fileHolding([7])).byteLength).toBe(1);
  });

  it('throws for a missing file', () => {
    expect(() => fileBytes(join(tmpdir(), 'no-such-file.bin'))).toThrow();
  });
});
