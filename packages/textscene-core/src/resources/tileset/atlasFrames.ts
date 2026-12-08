import { rect2Intersects, type Rect2 } from '../../godot/math/rect2.js';
import type { Vector2 } from '../../godot/math/vector.js';

export interface AtlasFrames {
  rect: Rect2;
  count: number;
  columns: number;
  separation: Vector2;
}

export function frameBounds({ rect, count, columns, separation }: AtlasFrames): Rect2 {
  if (count <= 1) return rect;
  const width = Math.min(columns || count, count);
  return {
    ...rect,
    w: rect.w + (width - 1) * (rect.w + separation.x),
    h: rect.h + Math.floor((count - 1) / width) * (rect.h + separation.y),
  };
}

// tile_set.cpp:5200-5214 checks the occupied cells of each frame, including a partial last row.
function hitsFrame({ rect, count, columns, separation }: AtlasFrames, other: Rect2): boolean {
  const width = columns || count;
  const stepX = rect.w + separation.x;
  const stepY = rect.h + separation.y;
  const col = Math.max(0, Math.floor((other.x - rect.x - rect.w) / stepX) + 1);
  const row = Math.max(0, Math.floor((other.y - rect.y - rect.h) / stepY) + 1);
  return (
    col < width &&
    row * width + col < count &&
    rect.x + col * stepX < other.x + other.w &&
    rect.y + row * stepY < other.y + other.h
  );
}

interface FrameAxis {
  start: bigint;
  step: bigint;
  size: bigint;
  count: bigint;
}

// Each complete row has the same columns. Only the last row can be shorter.
function* frameGrids({ rect, count, columns, separation }: AtlasFrames) {
  const width = Math.min(columns || count, count);
  const rows = Math.floor(count / width);
  const x = {
    start: BigInt(rect.x),
    step: BigInt(rect.w + separation.x),
    size: BigInt(rect.w),
    count: BigInt(width),
  };
  const y = {
    start: BigInt(rect.y),
    step: BigInt(rect.h + separation.y),
    size: BigInt(rect.h),
    count: BigInt(rows),
  };
  yield { x, y };
  const tail = count % width;
  if (tail)
    yield { x: { ...x, count: BigInt(tail) }, y: { ...y, start: y.start + y.count * y.step, count: 1n } };
}

// Tests whether (start + i * step) mod period falls below limit for any of the count indices.
function residueBelow(count: bigint, start: bigint, step: bigint, period: bigint, limit: bigint): boolean {
  while (count > 0n) {
    start %= period;
    step %= period;
    // Reversing the progression keeps its residues and makes the next modulus at most half this one.
    if (step * 2n > period) {
      start = (start + (count - 1n) * step) % period;
      step = period - step;
    }
    if (start < limit) return true;
    if (step === 0n) return false;
    // After each wrap j, the first residue is (start - j * period) mod step.
    count = (start + (count - 1n) * step) / period;
    const wrapStep = step - (period % step);
    start += wrapStep;
    period = step;
    step = wrapStep;
  }
  return false;
}

function axesIntersect(a: FrameAxis, b: FrameAxis): boolean {
  // Clip the first progression to frames touching the full extent of the second.
  const gap = b.start - a.start - a.size + 1n;
  const first = gap <= 0n ? 0n : (gap + a.step - 1n) / a.step;
  const farEdge = b.start + (b.count - 1n) * b.step + b.size - 1n - a.start;
  if (first >= a.count || farEdge < 0n) return false;
  const last = farEdge / a.step;
  const end = last < a.count ? last + 1n : a.count;
  if (first >= end) return false;
  // The rightmost cell of a frame can reach the preceding start in b across these offsets.
  const start = a.start + first * a.step + a.size - 1n - b.start;
  return residueBelow(end - first, start, a.step, b.step, a.size + b.size - 1n);
}

export function framesIntersect(first: AtlasFrames, second: AtlasFrames): boolean {
  if (first.count === 1 && second.count === 1) return rect2Intersects(first.rect, second.rect);
  if (first.count === 1) return hitsFrame(second, first.rect);
  if (second.count === 1) return hitsFrame(first, second.rect);
  if (!rect2Intersects(frameBounds(first), frameBounds(second))) return false;
  for (const a of frameGrids(first)) {
    for (const b of frameGrids(second)) {
      if (axesIntersect(a.x, b.x) && axesIntersect(a.y, b.y)) return true;
    }
  }
  return false;
}
