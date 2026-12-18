import { describe, expect, it } from 'vitest';
import { heldRows } from './liveRows';

describe('heldRows', () => {
  it('holds the buffer at a version that no frame moves', () => {
    const rows = new Float32Array(20);
    expect(heldRows(rows)).toEqual({ rows, version: 0 });
  });
});
