import { describe, expect, it } from 'vitest';
import { formatBytes } from './formatTimes.js';

describe('formatBytes', () => {
  it('can display a per-frame average under one byte', () => {
    expect(formatBytes(0.25)).toBe('0.3 B');
    expect(formatBytes(0)).toBe('0 B');
  });

  it('uses binary units at their boundaries', () => {
    expect(formatBytes(1024)).toBe('1.0 KiB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MiB');
  });

  it('distinguishes missing storage estimates from zero', () => {
    expect(formatBytes(null)).toBe('unknown');
  });
});
