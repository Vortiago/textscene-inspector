import type { Rect2 } from '../../../godot/math/rect2';
import { isEqualApproxf } from '../../../godot/math/realMath';
import type { SolvedControl } from './controlRectSolver';
import type { SolveNode } from './solveTree';

type SolvedControls = ReadonlyMap<string, SolvedControl>;

/** The rects of one solve pass, as the minimum sizes of the next pass read them. */
export interface TentativeRects {
  rectOf(n: SolveNode): Rect2 | undefined;
  /** Whether `later` holds each value read here, so a pass over it repeats the pass that read them. */
  holdIn(later: SolvedControls): boolean;
}

/** The rects in `solved`, which note each value that a minimum size reads. */
export function tentativeRects(solved: SolvedControls): TentativeRects {
  const readByPath = new Map<string, Partial<Rect2>>();
  const noteRead = (path: string, rect: Rect2, key: keyof Rect2) => {
    readByPath.set(path, { ...readByPath.get(path), [key]: rect[key] });
    return rect[key];
  };

  return {
    rectOf({ path }) {
      const rect = solved.get(path)?.rect;
      if (!rect) return undefined;
      return {
        get x() {
          return noteRead(path, rect, 'x');
        },
        get y() {
          return noteRead(path, rect, 'y');
        },
        get w() {
          return noteRead(path, rect, 'w');
        },
        get h() {
          return noteRead(path, rect, 'h');
        },
      };
    },
    holdIn: (later) =>
      [...readByPath].every(([path, read]) => {
        const rect = later.get(path)?.rect;
        // A size within this tolerance resizes nothing in Godot (`control.cpp:1803`).
        return rect !== undefined && rectKeys(read).every((key) => isEqualApproxf(read[key]!, rect[key]));
      }),
  };
}

const rectKeys = (read: Partial<Rect2>) => Object.keys(read) as (keyof Rect2)[];
