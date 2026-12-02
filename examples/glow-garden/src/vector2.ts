import { variant, type SceneValue, type Variant } from '@textscene/renderer';

export interface Vector2 {
  readonly x: number;
  readonly y: number;
}

export function readVector2(value: SceneValue | null): Vector2 {
  const [x, y] = (typeof value === 'object' && value?.type === 'Vector2' && value.components) || [];
  if (x === undefined || y === undefined) throw new Error(`expected a Vector2, got ${JSON.stringify(value)}`);
  return { x, y };
}

export function vector2({ x, y }: Vector2): Variant {
  return variant(`Vector2(${x}, ${y})`);
}

export function distance(a: Vector2, b: Vector2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
