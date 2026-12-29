import type { Vector2 } from '../vector';

/** @canonical The corners of a path that a test writes as `x,y x,y` */
export const path = (text: string): Vector2[] =>
  text.split(' ').map((corner) => {
    const [x, y] = corner.split(',').map(Number);
    return { x: x!, y: y! };
  });
