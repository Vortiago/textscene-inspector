import { describe, expect, it } from 'vitest';
import { framesIntersect, type AtlasFrames } from './atlasFrames';

function occupiedCells({ rect, columns, count, separation }: AtlasFrames): Set<string> {
  const cells = new Set<string>();
  for (let frame = 0; frame < count; frame++) {
    const col = columns ? frame % columns : frame;
    const row = columns ? Math.floor(frame / columns) : 0;
    for (let dx = 0; dx < rect.w; dx++) {
      for (let dy = 0; dy < rect.h; dy++) {
        cells.add(
          `${rect.x + col * (rect.w + separation.x) + dx}:${rect.y + row * (rect.h + separation.y) + dy}`
        );
      }
    }
  }
  return cells;
}

describe('atlas frame intersection', () => {
  it('matches occupied cells across gaps, partial rows and unequal frame sizes', () => {
    const layouts: AtlasFrames[] = [];
    for (const count of [1, 4, 7]) {
      for (const columns of [0, 2, 3]) {
        for (let offset = 0; offset < 5; offset++) {
          layouts.push({
            rect: { x: offset, y: 4 - offset, w: 1 + (offset % 3), h: 1 + (offset % 2) },
            separation: { x: 4 - offset, y: offset },
            columns,
            count,
          });
        }
      }
    }
    const cases = layouts.map((layout) => ({ layout, cells: occupiedCells(layout) }));
    for (const a of cases) {
      for (const b of cases) {
        const intersects = [...a.cells].some((cell) => b.cells.has(cell));
        expect(framesIntersect(a.layout, b.layout)).toBe(intersects);
      }
    }
  });

  it('compares a billion interleaved frames and detects a collision at the final frame', () => {
    const even = {
      rect: { x: 0, y: 0, w: 1, h: 1 },
      columns: 0,
      separation: { x: 1, y: 0 },
      count: 1_000_000_000,
    };
    const odd = { ...even, rect: { ...even.rect, x: 1 } };
    expect(framesIntersect(even, odd)).toBe(false);
    const end = { ...odd, count: 2, rect: { ...odd.rect, x: 1_999_999_997 }, separation: { x: 0, y: 0 } };
    expect(framesIntersect(even, end)).toBe(true);
  });
});
