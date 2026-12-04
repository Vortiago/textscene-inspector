import { describe, expect, it } from 'vitest';
import { storedBoneWeight, unorm16 } from './unorm16';

describe('unorm16', () => {
  it('truncates, as the cast to uint16_t does', () => {
    expect(unorm16(0.75)).toBe(49151);
  });

  it('clamps a value outside 0 to 1', () => {
    expect([unorm16(-0.5), unorm16(1.5)]).toEqual([0, 65535]);
  });
});

describe('storedBoneWeight', () => {
  it('reads back a weight as the GPU reads its unorm16', () => {
    expect(storedBoneWeight(0.75)).toBe(Math.fround(49151 / 65535));
  });

  it('keeps 0 and 1 exact', () => {
    expect([storedBoneWeight(0), storedBoneWeight(1)]).toEqual([0, 1]);
  });
});
