import { describe, expect, it } from 'vitest';
import { describeSortKey } from '../../testing/sortKey.testkit';
import {
  compareOpaqueDraws,
  compareTransparentDraws,
  type OpaqueDrawKey,
  type TransparentDrawKey,
} from './drawSort';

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

describe('the priority of an opaque draw', () => {
  it('draws -128, -1, 0 and 127 in that order, as the key stores the priority plus 128', () => {
    const order = [127, 0, -1, -128].map((priority) => key({ priority })).sort(compareOpaqueDraws);

    expect(order.map((draw) => draw.priority)).toEqual([-128, -1, 0, 127]);
  });
});

describeSortKey<TransparentDrawKey>('compareTransparentDraws', compareTransparentDraws, {
  priority: { godot: 'render_forward_clustered.h:715', first: -1, second: 0 },
  depth: { godot: 'render_forward_clustered.h:715', first: 12, second: 3 },
  instanceOrder: { godot: 'render_forward_clustered.cpp:942', first: 1, second: 2 },
  surfaceIndex: { godot: 'render_forward_clustered.cpp:4147-4148', first: 1, second: 0 },
  pass: { godot: 'render_forward_clustered.cpp:4183-4241', first: 2, second: 1 },
});

describe('the depth of a transparent draw', () => {
  it('draws a negative depth, from an offset past the camera, after every positive one', () => {
    const at = (depth: number): TransparentDrawKey => ({
      priority: 0,
      depth,
      instanceOrder: 0,
      surfaceIndex: 0,
      pass: 0,
    });

    expect(compareTransparentDraws(at(0.5), at(-2))).toBeLessThan(0);
  });
});
