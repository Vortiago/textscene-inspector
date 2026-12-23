import { describe, expect, it } from 'vitest';
import { describeSortKey } from '../../testing/sortKey.testkit';
import { compareOpaqueDraws, type OpaqueDrawKey } from './drawSort';

const key = (overrides: Partial<OpaqueDrawKey> = {}): OpaqueDrawKey => ({
  priority: 0,
  shaderRank: 0,
  materialRank: 0,
  ...overrides,
});

describeSortKey<OpaqueDrawKey>('compareOpaqueDraws', compareOpaqueDraws, {
  priority: { godot: 'render_forward_clustered.h:521', first: 0, second: 1 },
  shaderRank: { godot: 'render_forward_clustered.h:520', first: 1, second: 2 },
  materialRank: { godot: 'render_forward_clustered.h:517-519', first: 1, second: 2 },
});

describe('the priority of a draw', () => {
  it('draws priority 127 before priority -128, as the key stores it in 8 unsigned bits', () => {
    expect(compareOpaqueDraws(key({ priority: 127 }), key({ priority: -128 }))).toBeLessThan(0);
  });

  it('draws a negative priority after priority 0, the more negative one first', () => {
    const order = [key({ priority: -1 }), key({ priority: 0 }), key({ priority: -128 })].sort(
      compareOpaqueDraws
    );

    expect(order.map((draw) => draw.priority)).toEqual([0, -128, -1]);
  });
});
